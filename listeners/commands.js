// listeners/commands.js
const db = require('../config/database');

module.exports = (app) => {
  // 1. /장비대여 명령어
  app.command('/장비대여', async ({ command, ack, client }) => {
    await ack();
    try {
      const result = await db.query("SELECT id, name, serial_number FROM equipments WHERE status = 'available'");
      const availableEquipments = result.rows;

      if (availableEquipments.length === 0) {
        await client.chat.postEphemeral({
          channel: command.channel_id,
          user: command.user_id,
          text: '😢 현재 대여 가능한 장비가 없습니다.'
        });
        return;
      }

      const equipmentOptions = availableEquipments.map(eq => ({
        text: { type: 'plain_text', text: `${eq.name} (${eq.serial_number})` },
        value: String(eq.id)
      }));

      await client.views.open({
        trigger_id: command.trigger_id,
        view: {
          type: 'modal',
          callback_id: 'equipment_rental_modal',
          title: { type: 'plain_text', text: '💻 사내 장비 대여' },
          blocks: [
            { type: 'section', text: { type: 'mrkdwn', text: '필요한 장비를 선택해 주세요. 👇' } },
            {
              type: 'input',
              block_id: 'equipment_selection_block',
              element: {
                type: 'static_select',
                action_id: 'selected_equipment',
                placeholder: { type: 'plain_text', text: '장비 선택...' },
                options: equipmentOptions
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

  // 2. /장비반납 명령어
  app.command('/장비반납', async ({ command, ack, client }) => {
    await ack();
    try {
      const renterName = command.user_name;
      const query = `
        SELECT r.id as rental_id, e.id as equipment_id, e.name, e.serial_number 
        FROM rentals r
        JOIN equipments e ON r.equipment_id = e.id
        WHERE r.renter_name = $1 AND r.status = 'approved' AND r.returned_at IS NULL
      `;
      const result = await db.query(query, [renterName]);
      const myActiveRentals = result.rows;

      if (myActiveRentals.length === 0) {
          await client.chat.postEphemeral({
              channel: command.channel_id,
              user: command.user_id,
              text: '✅ 현재 반납할 장비가 없습니다. (승인 대기 중이거나 모두 반납 완료!)'
          });
          return;
      }

      const returnOptions = myActiveRentals.map(rental => ({
        text: { type: 'plain_text', text: `${rental.name} (${rental.serial_number})` },
        value: `${rental.rental_id}_${rental.equipment_id}` 
      }));

      await client.views.open({
        trigger_id: command.trigger_id,
        view: {
          type: 'modal',
          callback_id: 'equipment_return_modal',
          title: { type: 'plain_text', text: '🔄 장비 반납' },
          blocks: [
            { type: 'section', text: { type: 'mrkdwn', text: '반납할 장비를 선택해 주세요.' } },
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


  // listeners/commands.js 에 추가
app.command('/장비관리', async ({ command, ack, client }) => {
  await ack();
  
  // 1. 관리자 권한 체크
  const adminIds = process.env.ADMIN_IDS ? process.env.ADMIN_IDS.split(',') : [];
  if (!adminIds.includes(command.user_id)) {
    return await client.chat.postEphemeral({
      channel: command.channel_id,
      user: command.user_id,
      text: "🚫 관리자 전용 명령어입니다."
    });
  }

  try {
    // 2. 관리자 메인 메뉴 모달 띄우기
    await client.views.open({
      trigger_id: command.trigger_id,
      view: {
        type: 'modal',
        callback_id: 'admin_main_menu',
        title: { type: 'plain_text', text: '⚙️ 장비 관리자 메뉴' },
        blocks: [
          {
            type: "section",
            text: { type: "mrkdwn", text: "*어떤 작업을 수행하시겠습니까?*" },
            accessory: {
              type: "static_select",
              action_id: "admin_action_select",
              placeholder: { type: "plain_text", text: "작업 선택..." },
              options: [
                { text: { type: "plain_text", text: "🆕 새 장비 등록" }, value: "register" },
                { text: { type: "plain_text", text: "⚠️ 장비 강제 반납" }, value: "force_return" }
              ]
            }
          }
        ]
      }
    });
  } catch (error) {
    console.error(error);
  }
});

};

