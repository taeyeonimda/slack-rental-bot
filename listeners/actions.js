// listeners/actions.js
const db = require('../config/database');

module.exports = (app) => {
  // 1. 관리자 승인 버튼
  app.action('approve_rental', async ({ ack, body, action, client }) => {
    await ack();
    const rentalId = action.value;

    try {
      // 1. 데이터 확인 및 현재 상태 체크 (승인 대기 중인 것만)
      const rentalResult = await db.query(
        `SELECT r.equipment_id, r.renter_name, r.renter_id, r.status 
         FROM rentals r WHERE r.id = $1`, [rentalId]
      );

      if (rentalResult.rows.length === 0) return;
      const { equipment_id, renter_id, status } = rentalResult.rows[0];

      // 이미 처리된 요청인 경우 중단
      if (status !== 'pending') return;

      // 2. 트랜잭션 시작
      await db.query('BEGIN');
      
      await db.query(
        `UPDATE rentals SET status = 'approved', rented_at = CURRENT_TIMESTAMP WHERE id = $1`, 
        [rentalId]
      );
      await db.query(
        `UPDATE equipments SET status = 'rented' WHERE id = $1`, 
        [equipment_id]
      );

      await db.query('COMMIT'); // 트랜잭션 완료

      // 3. UI 업데이트 (버튼 제거)
      await client.chat.update({
        channel: body.channel.id,
        ts: body.message.ts,
        text: `✅ *승인 완료:* <@${renter_id}>님의 대여 요청을 승인했습니다.`,
        blocks: [] 
      });

      if (renter_id) {
        await client.chat.postMessage({
          channel: renter_id,
          text: `🎉 *승인 완료!* 요청하신 장비 대여가 승인되었습니다.`
        });
      }
    } catch (error) {
      await db.query('ROLLBACK'); // 에러 시 되돌리기
      console.error('승인 처리 에러:', error);
    }
  });

  // 2. 관리자 거절 버튼 (승인 로직과 유사하게 트랜잭션/체크 추가 권장)
  app.action('reject_rental', async ({ ack, body, action, client }) => {
    await ack();
    const rentalId = action.value;
    try {
      await db.query('BEGIN');
      
      const rentalInfo = await db.query(`SELECT equipment_id, renter_id FROM rentals WHERE id = $1`, [rentalId]);
      if (rentalInfo.rows.length === 0) {
        await db.query('ROLLBACK');
        return;
      }
      
      const { equipment_id, renter_id } = rentalInfo.rows[0];

      await db.query(`UPDATE rentals SET status = 'rejected' WHERE id = $1`, [rentalId]);
      await db.query(`UPDATE equipments SET status = 'available' WHERE id = $1`, [equipment_id]);

      await db.query('COMMIT');

      await client.chat.update({
        channel: body.channel.id,
        ts: body.message.ts,
        text: `❌ *거절 완료:* <@${renter_id}>님의 대여 요청을 거절했습니다.`,
        blocks: []
      });

      if (renter_id) {
        await client.chat.postMessage({
          channel: renter_id,
          text: `😢 *반려 안내:* 요청하신 장비 대여가 거절되었습니다.`
        });
      }
    } catch (error) {
      await db.query('ROLLBACK');
      console.error('거절 처리 에러:', error);
    }
  });

  // 3. 관리자 메뉴 선택 (모달 전환)
  app.action('admin_action_select', async ({ ack, body, client, action }) => {
    await ack();
    const selectedValue = action.selected_option.value;

    if (selectedValue === 'register') {
      await client.views.update({
        view_id: body.view.id,
        view: {
          type: 'modal',
          callback_id: 'register_equipment_modal',
          title: { type: 'plain_text', text: '🆕 새 장비 등록' },
          blocks: [
            {
              type: "input",
              block_id: "name_block",
              element: { type: "plain_text_input", action_id: "name_input" },
              label: { type: "plain_text", text: "장비명" }
            },
            {
              type: "input",
              block_id: "sn_block",
              element: { type: "plain_text_input", action_id: "sn_input" },
              label: { type: "plain_text", text: "시리얼 번호" }
            }
          ],
          submit: { type: 'plain_text', text: '등록하기' }
        }
      });
    } else if (selectedValue === 'force_return') {
      // 상단에 정의된 db를 그대로 사용 (require 중복 제거)
      const result = await db.query(`
        SELECT r.id as rental_id, e.name, r.renter_name 
        FROM rentals r JOIN equipments e ON r.equipment_id = e.id 
        WHERE r.status = 'approved' AND r.returned_at IS NULL
      `);
      
      const options = result.rows.map(r => ({
        text: { type: "plain_text", text: `[${r.renter_name}] ${r.name}` },
        value: String(r.rental_id)
      }));

      await client.views.update({
        view_id: body.view.id,
        view: {
          type: 'modal',
          callback_id: 'force_return_modal',
          title: { type: 'plain_text', text: '⚠️ 강제 반납 처리' },
          blocks: [
            {
              type: "input",
              block_id: "return_block",
              element: {
                type: "static_select",
                action_id: "rental_select",
                // options가 비어있으면 에러가 날 수 있으므로 대응
                options: options.length > 0 ? options : [{ text: { type: "plain_text", text: "대여 중인 장비 없음" }, value: "none" }]
              },
              label: { type: "plain_text", text: "반납할 대여 건 선택" }
            }
          ],
          submit: options.length > 0 ? { type: 'plain_text', text: '강제 반납 실행' } : undefined
        }
      });
    }
  });


  
};