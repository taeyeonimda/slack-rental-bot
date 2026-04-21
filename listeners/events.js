// listeners/events.js
const db = require('../config/database');

module.exports = (app) => {
  app.event('app_home_opened', async ({ event, client }) => {
    try {
      const query = `
        SELECT e.name, e.serial_number, e.status, 
               (SELECT renter_name FROM rentals WHERE equipment_id = e.id AND returned_at IS NULL LIMIT 1) as current_renter
        FROM equipments e
        ORDER BY e.category, e.name
      `;
      const result = await db.query(query);
      const allEquipments = result.rows;

      const blocks = [
        { type: "header", text: { type: "plain_text", text: "🏠 사내 장비 실시간 대시보드", emoji: true } },
        { type: "section", text: { type: "mrkdwn", text: `*조회 시간:* ${new Date().toLocaleString('ko-KR')}\n현재 우리 팀이 보유한 장비의 실시간 상태입니다.` } },
        { type: "divider" }
      ];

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

      await client.views.publish({
        user_id: event.user,
        view: { type: "home", blocks: blocks }
      });
    } catch (error) {
      console.error('❌ 홈 탭 렌더링 에러:', error);
    }
  });
};