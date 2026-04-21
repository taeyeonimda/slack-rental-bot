// config/database.js
const { Client } = require('pg');
require('dotenv').config();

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

// 다른 파일에서 이 db 객체를 가져다 쓸 수 있도록 내보냅니다.
module.exports = db;