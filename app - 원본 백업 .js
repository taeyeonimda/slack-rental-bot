// 환경 변수(.env) 불러오기
require('dotenv').config();

// 필요한 라이브러리 가져오기
const { App } = require('@slack/bolt');
const { Client } = require('pg');

// ---------------------------------------------------------
// 1. PostgreSQL 데이터베이스 연결 세팅
// ---------------------------------------------------------
const db = new Client({
    user: process.env.DB_USER,
    host: process.env.DB_HOST,
    database: process.env.DB_NAME,
    password: process.env.DB_PASSWORD,
    port: process.env.DB_PORT,
});

db.connect()
    .then(() => console.log('✅ PostgreSQL DB 연결에 성공했습니다!'))
    .catch(err => console.error('❌ DB 연결 에러:', err.stack));

// ---------------------------------------------------------
// 2. 슬랙 볼트(Bolt) 앱 초기화 (Socket Mode 사용)
// ---------------------------------------------------------
const app = new App({
    token: process.env.SLACK_BOT_TOKEN,
    signingSecret: process.env.SLACK_SIGNING_SECRET,
    socketMode: true, // 로컬 개발을 위해 소켓 모드 활성화
    appToken: process.env.SLACK_APP_TOKEN,
    port: process.env.PORT || 3000
});

// ---------------------------------------------------------
// 4. 슬랙 명령어(/장비대여) 수신 및 DB 연동 모달 창 띄우기
// ---------------------------------------------------------
app.command('/장비대여', async ({ command, ack, client }) => {
  await ack(); // 슬랙에게 "명령어 잘 받았어!" 라고 3초 안에 응답

  try {
    // 1. DB에서 '대여 가능(available)'한 장비 목록 가져오기
    const result = await db.query("SELECT id, name, serial_number FROM equipments WHERE status = 'available'");
    const availableEquipments = result.rows;

    // 2. 만약 대여 가능한 장비가 하나도 없다면?
    if (availableEquipments.length === 0) {
      await client.chat.postEphemeral({
        channel: command.channel_id,
        user: command.user_id,
        text: '😢 현재 대여 가능한 장비가 없습니다.'
      });
      return; // 빈 모달을 띄우지 않고 여기서 종료
    }

    // 3. DB 데이터를 슬랙 드롭다운 형식(options)으로 변환
    const equipmentOptions = availableEquipments.map(eq => {
      return {
        text: {
          type: 'plain_text',
          text: `${eq.name} (${eq.serial_number})` // 예: MacBook Pro 16" (APL-MBP-2024-001)
        },
        value: String(eq.id) // DB의 고유 ID (나중에 예약할 때 필요함)
      };
    });

    // 4. 슬랙 모달(Modal) 창 렌더링
    await client.views.open({
      trigger_id: command.trigger_id,
      view: {
        type: 'modal',
        callback_id: 'equipment_rental_modal',
        title: { type: 'plain_text', text: '💻 사내 장비 대여' },
        blocks: [
          {
            type: 'section',
            text: { type: 'mrkdwn', text: '필요한 장비를 선택해 주세요. 👇' }
          },
          {
            type: 'input', // 사용자의 입력을 받는 블록
            block_id: 'equipment_selection_block',
            element: {
              type: 'static_select', // 드롭다운 메뉴 컴포넌트
              action_id: 'selected_equipment',
              placeholder: { type: 'plain_text', text: '장비 선택...' },
              options: equipmentOptions // 여기서 아까 가공한 DB 데이터가 들어갑니다!
            },
            label: { type: 'plain_text', text: '대여할 장비' }
          }
        ],
        submit: { type: 'plain_text', text: '예약하기' }
      }
    });
  } catch (error) {
    console.error('❌ 모달 띄우기 에러:', error);
  }
});

// ---------------------------------------------------------
// 5. 모달 창 제출(예약하기 버튼) 처리 로직
// 기존 로직 
// ---------------------------------------------------------
// app.view('equipment_rental_modal', async ({ ack, body, view, client }) => {
//   // 1. 슬랙에게 "데이터 잘 받았어!" 라고 응답하며 모달 창 닫기 (필수)
//   await ack();

//   try {
//     // 2. 사용자가 선택한 데이터(장비 ID)와 누른 사람 정보 추출
//     const selectedEquipmentId = view.state.values.equipment_selection_block.selected_equipment.selected_option.value;
//     const renterId = body.user.id;   // 슬랙 고유 ID (예: U12345678)
//     const renterName = body.user.name; // 슬랙 닉네임

//     // 3. DB: 대여 이력(rentals) 테이블에 기록 남기기
//     await db.query(
//       `INSERT INTO rentals (equipment_id, renter_name) VALUES ($1, $2)`,
//       [selectedEquipmentId, renterName]
//     );

//     // 4. DB: 장비 마스터(equipments) 상태를 '대여 중(rented)'으로 변경
//     await db.query(
//       `UPDATE equipments SET status = 'rented' WHERE id = $1`,
//       [selectedEquipmentId]
//     );

//     // 5. 예약 성공 메시지를 봇이 DM(개인 메시지)으로 보내주기
//     await client.chat.postMessage({
//       channel: renterId,
//       text: `🎉 *예약 완료!* 선택하신 장비(ID: ${selectedEquipmentId})의 대여 처리가 완료되었습니다.`
//     });

//     console.log(`✅ [대여 성공] ${renterName}님이 장비(ID: ${selectedEquipmentId})를 대여했습니다.`);

//   } catch (error) {
//     console.error('❌ 예약 처리 중 에러 발생:', error);
//   }
// });

// ---------------------------------------------------------
// 5. 모달 창 제출 (관리자에게 승인 요청 보내기)
// ---------------------------------------------------------
app.view('equipment_rental_modal', async ({ ack, body, view, client }) => {
  await ack();

  try {
    const selectedValue = view.state.values.equipment_selection_block.selected_equipment.selected_option.value;
    const selectedText = view.state.values.equipment_selection_block.selected_equipment.selected_option.text.text; // 선택한 장비 이름
    const renterId = body.user.id;   
    const renterName = body.user.name;

    // 1. DB: 대여 이력에 'pending(대기 중)' 상태로 Insert 하고, 방금 생성된 예약 번호(id)를 가져옵니다.
    // 💡 변경: DB 쿼리에 renter_id ($3) 추가
    const insertResult = await db.query(
      `INSERT INTO rentals (equipment_id, renter_name, renter_id, status) VALUES ($1, $2, $3, 'pending') RETURNING id`,
      [selectedValue, renterName, renterId]
    );
    const newRentalId = insertResult.rows[0].id;

    // 2. DB: 다른 사람이 동시에 신청하지 못하도록 장비 상태를 'pending(대기 중)'으로 변경
    await db.query(`UPDATE equipments SET status = 'pending' WHERE id = $1`, [selectedValue]);

    // 3. 신청자에게 임시 안내 메시지 전송
    await client.chat.postMessage({
      channel: renterId,
      text: `⏳ *승인 대기 중:* ${selectedText} 대여를 신청했습니다. 관리자의 승인을 기다려주세요.`
    });

    // 4. 관리자에게 [승인/거절] 버튼이 포함된 메시지 전송!
    // (지금은 테스트를 위해 봇이 신청자 본인에게 관리자 메시지를 보내도록 설정했습니다. 나중에 채널 ID로 바꿉니다.)
    // U0AD07R9PDX
    // const adminChannelId = renterId; // TODO: 실제 운영 시 관리자 채널 ID(예: C123456)로 변경
    const adminChannelId = process.env.ADMIN_NOTIFICATION_ID; // .env 파일에서 가져오기

    await client.chat.postMessage({
      channel: adminChannelId,
      text: `🔔 *새로운 대여 승인 요청*`,
      blocks: [
        {
          type: "section",
          text: { type: "mrkdwn", text: `*대여 요청자:* <@${renterId}>\n*요청 장비:* ${selectedText}\n승인하시겠습니까?` }
        },
        {
          type: "actions",
          elements: [
            {
              type: "button",
              text: { type: "plain_text", text: "✅ 승인" },
              style: "primary",
              action_id: "approve_rental",
              value: String(newRentalId) // 버튼을 누르면 이 대여 ID가 서버로 전송됩니다.
            },
            {
              type: "button",
              text: { type: "plain_text", text: "❌ 거절" },
              style: "danger",
              action_id: "reject_rental",
              value: String(newRentalId)
            }
          ]
        }
      ]
    });

  } catch (error) {
    console.error('❌ 예약 요청 처리 중 에러:', error);
  }
});

// ---------------------------------------------------------
// 6. 슬랙 명령어(/장비반납) 수신 및 모달 창 띄우기
// ---------------------------------------------------------
app.command('/장비반납', async ({ command, ack, client }) => {
  await ack();

  try {
    const renterName = command.user_name; // 명령어를 입력한 사용자의 슬랙 이름

    // 1. DB에서 '내가 빌렸고, 아직 반납 안 한(returned_at IS NULL)' 장비 목록 가져오기
    // 장비 이름도 화면에 보여줘야 하므로 JOIN을 사용합니다.
    // 💡 변경된 부분: r.status = 'approved' 조건을 추가하여 더욱 명확하게 조회합니다.
    const query = `
      SELECT r.id as rental_id, e.id as equipment_id, e.name, e.serial_number 
      FROM rentals r
      JOIN equipments e ON r.equipment_id = e.id
      WHERE r.renter_name = $1 AND r.status = 'approved' AND r.returned_at IS NULL
    `;
    const result = await db.query(query, [renterName]);
    const myActiveRentals = result.rows;

    // 2. 만약 반납할 장비가 없다면?
    if (myActiveRentals.length === 0) {
        await client.chat.postEphemeral({
            channel: command.channel_id,
            user: command.user_id,
            text: '✅ 현재 반납할 장비가 없습니다. (승인 대기 중이거나 모두 반납 완료!)'
        });
        return;
    }

    // 3. 슬랙 드롭다운 형식으로 데이터 가공 (value에 rental_id와 equipment_id를 둘 다 넣는 꼼수 사용)
    const returnOptions = myActiveRentals.map(rental => {
      return {
        text: {
          type: 'plain_text',
          text: `${rental.name} (${rental.serial_number})`
        },
        // 나중에 DB 업데이트할 때 둘 다 필요하므로 "대여ID_장비ID" 형태로 묶어서 넘깁니다.
        value: `${rental.rental_id}_${rental.equipment_id}` 
      };
    });

    // 4. 슬랙 반납 모달(Modal) 창 렌더링
    await client.views.open({
      trigger_id: command.trigger_id,
      view: {
        type: 'modal',
        callback_id: 'equipment_return_modal',
        title: { type: 'plain_text', text: '🔄 장비 반납' },
        blocks: [
          {
            type: 'section',
            text: { type: 'mrkdwn', text: '반납할 장비를 선택해 주세요.' }
          },
          {
            type: 'input',
            block_id: 'return_selection_block',
            element: {
              type: 'static_select',
              action_id: 'selected_rental',
              placeholder: { type: 'plain_text', text: '반납 장비 선택...' },
              options: returnOptions
            },
            label: { type: 'plain_text', text: '내가 대여 중인 장비' }
          }
        ],
        submit: { type: 'plain_text', text: '반납하기' }
      }
    });
  } catch (error) {
    console.error('❌ 반납 모달 띄우기 에러:', error);
  }
});


// ---------------------------------------------------------
// 7. 모달 창 제출(반납하기 버튼) 처리 로직
// ---------------------------------------------------------
app.view('equipment_return_modal', async ({ ack, body, view, client }) => {
  await ack();

  try {
    // 1. 모달에서 아까 꼼수로 묶어서 보낸 "대여ID_장비ID" 문자열을 가져와서 다시 쪼갭니다.
    const selectedValue = view.state.values.return_selection_block.selected_rental.selected_option.value;
    const [rentalId, equipmentId] = selectedValue.split('_'); 
    
    const renterId = body.user.id;

    // 2. DB: 대여 이력(rentals) 테이블에 실제 반납 시간(CURRENT_TIMESTAMP) 찍기
    await db.query(
      `UPDATE rentals SET status = 'finished', returned_at = CURRENT_TIMESTAMP WHERE id = $1`,
      [rentalId]
    );

    // 3. DB: 장비 마스터(equipments) 상태를 다시 '대여 가능(available)'으로 변경
    await db.query(
      `UPDATE equipments SET status = 'available' WHERE id = $1`,
      [equipmentId]
    );

    // 4. 반납 성공 메시지 DM 전송
    await client.chat.postMessage({
      channel: renterId,
      text: `✅ *반납 완료!* 장비가 정상적으로 반납 처리되었습니다. 감사합니다.`
    });

    console.log(`✅ [반납 성공] ${body.user.name}님이 장비(ID: ${equipmentId})를 반납했습니다.`);

  } catch (error) {
    console.error('❌ 반납 처리 중 에러 발생:', error);
  }
});

// ---------------------------------------------------------
// 9. 관리자 [승인] / [거절] 버튼 클릭 이벤트 처리
// ---------------------------------------------------------
// ✅ 승인 버튼 로직
app.action('approve_rental', async ({ ack, body, action, client }) => {
  await ack();
  const rentalId = action.value;

  try {

    // 💡 변경: DB에서 renter_id 도 같이 가져옵니다.
    const rentalInfo = await db.query(`SELECT equipment_id, renter_name, renter_id FROM rentals WHERE id = $1`, [rentalId]);
    const { equipment_id, renter_name, renter_id } = rentalInfo.rows[0];
    
    // 1. DB 업데이트: rentals 상태는 'approved', 장비 상태는 'rented'로 변경
    await db.query(`UPDATE rentals SET status = 'approved', rented_at = CURRENT_TIMESTAMP WHERE id = $1`, [rentalId]);
    await db.query(`UPDATE equipments SET status = 'rented' WHERE id = $1`, [equipment_id]);

    // 2. 관리자 메시지 변경 (버튼을 없애고 승인 완료 텍스트로 대체)
    await client.chat.update({
      channel: body.channel.id,
      ts: body.message.ts,
      text: `✅ *승인 완료:* ${renter_name}님의 대여 요청을 승인했습니다.`,
      blocks: [] // 빈 배열로 보내면 버튼 블록이 사라집니다.
    });

    // 💡 추가: 신청자 본인에게 승인 알림 DM 보내기!
    if (renter_id) {
      await client.chat.postMessage({
        channel: renter_id,
        text: `🎉 *승인 완료!* 요청하신 장비 대여가 승인되었습니다. 지금 바로 사용하셔도 좋습니다.`
      });
    }


    // 3. 신청자에게 최종 완료 알림 전송 (신청자 슬랙 ID를 찾아야 하지만, 여기선 단순 텍스트로 시뮬레이션)
    console.log(`[승인됨] ${renter_name}님의 대여가 승인되었습니다.`);

  } catch (error) {
    console.error('승인 처리 에러:', error);
  }
});

// ❌ 거절 버튼 로직
app.action('reject_rental', async ({ ack, body, action, client }) => {
  await ack();
  const rentalId = action.value;

  try {
    // 1. DB 업데이트: rentals 상태는 'rejected', 장비는 다시 'available'로 복구
    // 💡 변경: DB에서 renter_id 도 같이 가져옵니다.
    const rentalInfo = await db.query(`SELECT equipment_id, renter_name, renter_id FROM rentals WHERE id = $1`, [rentalId]);
    const { equipment_id, renter_name, renter_id } = rentalInfo.rows[0];

    await db.query(`UPDATE rentals SET status = 'rejected' WHERE id = $1`, [rentalId]);
    await db.query(`UPDATE equipments SET status = 'available' WHERE id = $1`, [equipment_id]);

    // 2. 관리자 메시지 업데이트
    await client.chat.update({
      channel: body.channel.id,
      ts: body.message.ts,
      text: `❌ *거절 완료:* ${renter_name}님의 대여 요청을 거절했습니다.`,
      blocks: []
    });

    // 💡 추가: 신청자 본인에게 거절 알림 DM 보내기!
    if (renter_id) {
      await client.chat.postMessage({
        channel: renter_id,
        text: `😢 *반려 안내:* 아쉽게도 요청하신 장비 대여가 거절되었습니다. 자세한 사항은 관리자에게 문의해 주세요.`
      });
    }

    console.log(`[거절됨] ${renter_name}님의 대여가 거절되었습니다.`);

  } catch (error) {
    console.error('거절 처리 에러:', error);
  }
});


// ---------------------------------------------------------
// 8. App Home (홈 탭) 대시보드 구성
// ---------------------------------------------------------
app.event('app_home_opened', async ({ event, client }) => {
  try {
    // 1. DB에서 전체 장비 목록 및 현재 대여 중인 정보 가져오기
    // 장비 상태와 현재 대여자의 이름을 조인해서 가져옵니다.
    const query = `
      SELECT e.name, e.serial_number, e.status, 
             (SELECT renter_name FROM rentals WHERE equipment_id = e.id AND returned_at IS NULL LIMIT 1) as current_renter
      FROM equipments e
      ORDER BY e.category, e.name
    `;
    const result = await db.query(query);
    const allEquipments = result.rows;

    // 2. 슬랙 홈 탭에 보여줄 블록(UI) 조립
    const blocks = [
      {
        type: "header",
        text: { type: "plain_text", text: "🏠 사내 장비 실시간 대시보드", emoji: true }
      },
      {
        type: "section",
        text: { type: "mrkdwn", text: `*조회 시간:* ${new Date().toLocaleString('ko-KR')}\n현재 우리 팀이 보유한 장비의 실시간 상태입니다.` }
      },
      { type: "divider" }
    ];

    // 3. 장비 데이터를 순회하며 리스트 아이템 생성
    allEquipments.forEach(eq => {
      let statusText = eq.status === 'available' ? "✅ *대여 가능*" : `🔴 *대여 중* (${eq.current_renter || '확인 불가'})`;
      
      blocks.push({
        type: "section",
        text: {
          type: "mrkdwn",
          text: `*${eq.name}*\n>시리얼: \`${eq.serial_number}\` | 상태: ${statusText}`
        }
      });
    });

    // 4. 최종 홈 탭 화면 게시(Publish)
    await client.views.publish({
      user_id: event.user,
      view: {
        type: "home",
        blocks: blocks
      }
    });

  } catch (error) {
    console.error('❌ 홈 탭 렌더링 에러:', error);
  }
});


// ---------------------------------------------------------
// 3. 서버 실행
// ---------------------------------------------------------
(async () => {
    try {
        // 슬랙 앱 시작
        await app.start();
        console.log('⚡️ 슬랙 예약/대여 봇 서버가 실행되었습니다!');
    } catch (error) {
        console.log('⚠️ 슬랙 토큰이 아직 설정되지 않아 슬랙 연결에는 실패했습니다. (정상입니다)');
    }
})();