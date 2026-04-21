// listeners/views.js
const db = require('../config/database');

module.exports = (app) => {
  // 1. 대여 예약하기 버튼 제출
  app.view('equipment_rental_modal', async ({ ack, body, view, client }) => {
    await ack();
    try {
      const selectedValue = view.state.values.equipment_selection_block.selected_equipment.selected_option.value;
      const selectedText = view.state.values.equipment_selection_block.selected_equipment.selected_option.text.text; 
      const renterId = body.user.id;   
      const renterName = body.user.name;

      const insertResult = await db.query(
        `INSERT INTO rentals (equipment_id, renter_name, renter_id, status) VALUES ($1, $2, $3, 'pending') RETURNING id`,
        [selectedValue, renterName, renterId]
      );
      const newRentalId = insertResult.rows[0].id;

      await db.query(`UPDATE equipments SET status = 'pending' WHERE id = $1`, [selectedValue]);

      await client.chat.postMessage({
        channel: renterId,
        text: `⏳ *승인 대기 중:* ${selectedText} 대여를 신청했습니다. 관리자의 승인을 기다려주세요.`
      });

      const adminChannelId = process.env.ADMIN_NOTIFICATION_ID; 

      await client.chat.postMessage({
        channel: adminChannelId,
        text: `🔔 *새로운 대여 승인 요청*`,
        blocks: [
          { type: "section", text: { type: "mrkdwn", text: `*대여 요청자:* <@${renterId}>\n*요청 장비:* ${selectedText}\n승인하시겠습니까?` } },
          {
            type: "actions",
            elements: [
              { type: "button", text: { type: "plain_text", text: "✅ 승인" }, style: "primary", action_id: "approve_rental", value: String(newRentalId) },
              { type: "button", text: { type: "plain_text", text: "❌ 거절" }, style: "danger", action_id: "reject_rental", value: String(newRentalId) }
            ]
          }
        ]
      });
    } catch (error) {
      console.error('❌ 예약 요청 처리 중 에러:', error);
    }
  });

  // 2. 장비 반납하기 버튼 제출
  app.view('equipment_return_modal', async ({ ack, body, view, client }) => {
    await ack();
    try {
      const selectedValue = view.state.values.return_selection_block.selected_rental.selected_option.value;
      const [rentalId, equipmentId] = selectedValue.split('_'); 
      const renterId = body.user.id;

      await db.query(`UPDATE rentals SET status = 'finished', returned_at = CURRENT_TIMESTAMP WHERE id = $1`, [rentalId]);
      await db.query(`UPDATE equipments SET status = 'available' WHERE id = $1`, [equipmentId]);

      await client.chat.postMessage({
        channel: renterId,
        text: `✅ *반납 완료!* 장비가 정상적으로 반납 처리되었습니다. 감사합니다.`
      });
      console.log(`✅ [반납 성공] ${body.user.name}님이 장비(ID: ${equipmentId})를 반납했습니다.`);
    } catch (error) {
      console.error('❌ 반납 처리 중 에러 발생:', error);
    }
  });

    // listeners/views.js 에 추가
    // 1. 새 장비 등록 처리
    app.view('register_equipment_modal', async ({ ack, body, view }) => {
        await ack();
        const name = view.state.values.name_block.name_input.value;
        const sn = view.state.values.sn_block.sn_input.value;
        const db = require('../config/database');

        await db.query(`INSERT INTO equipments (name, serial_number, status) VALUES ($1, $2, 'available')`, [name, sn]);
        console.log(`✅ 신규 장비 등록 완료: ${name}`);
    });

    // 2. 강제 반납 처리
    app.view('force_return_modal', async ({ ack, body, view, client }) => {
        await ack();
        const rentalId = view.state.values.return_block.rental_select.selected_option.value;
        if (rentalId === 'none') return;

        const db = require('../config/database');
        const rentalInfo = await db.query(`SELECT equipment_id, renter_id FROM rentals WHERE id = $1`, [rentalId]);
        const { equipment_id, renter_id } = rentalInfo.rows[0];

        await db.query(`UPDATE rentals SET status = 'finished', returned_at = CURRENT_TIMESTAMP WHERE id = $1`, [rentalId]);
        await db.query(`UPDATE equipments SET status = 'available' WHERE id = $1`, [equipment_id]);

        // 원 대여자에게 알림 (선택 사항)
        if (renter_id) {
            await client.chat.postMessage({
            channel: renter_id,
            text: `📢 관리자에 의해 장비 반납 처리가 완료되었습니다.`
            });
        }
    });



};

