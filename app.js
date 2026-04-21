// app.js
require('dotenv').config();
const { App } = require('@slack/bolt');

// 1. 슬랙 볼트(Bolt) 앱 초기화
const app = new App({
    token: process.env.SLACK_BOT_TOKEN,
    signingSecret: process.env.SLACK_SIGNING_SECRET,
    socketMode: true,
    appToken: process.env.SLACK_APP_TOKEN,
    port: process.env.PORT || 3000
});

// 2. 분리해둔 모듈(부품)들을 가져와서 조립합니다.
// (참고: config/database.js 는 여기서 따로 안 불러와도 각 listener 파일에서 알아서 불러다 씁니다)
require('./listeners/commands')(app); // 명령어 수신 등록
require('./listeners/views')(app);    // 모달 폼 제출 등록
require('./listeners/actions')(app);  // 버튼 클릭 액션 등록
require('./listeners/events')(app);   // 홈 탭 등 이벤트 등록

// 3. 서버 실행
(async () => {
    try {
        await app.start();
        console.log('⚡️ 슬랙 예약/대여 봇 서버가 실행되었습니다!');
    } catch (error) {
        console.error('⚠️ 서버 실행 에러:', error);
    }
})();