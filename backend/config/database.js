const mysql = require('mysql2');
require('dotenv').config();

const db = mysql.createConnection({
    host: process.env.DB_HOST || 'localhost',
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'chat_db'
});

// Initialize database tables
const initDatabase = async () => {
    try {
        // Create database if it doesn't exist
        const connection = mysql.createConnection({
            host: process.env.DB_HOST || 'localhost',
            user: process.env.DB_USER || 'root',
            password: process.env.DB_PASSWORD || ''
        });

        await new Promise((resolve, reject) => {
            connection.query('CREATE DATABASE IF NOT EXISTS chat_db', (err, result) => {
                if (err) reject(err);
                else resolve(result);
            });
        });

        connection.end();

        // Now connect to the database and create tables
        db.connect((err) => {
            if (err) {
                console.error('Database connection failed:', err);
                return;
            }
            console.log('Connected to MySQL database');
        });

        // Create tables
        const createTables = () => {
            // Create users table
            db.query(`
                CREATE TABLE IF NOT EXISTS users (
                    id INT AUTO_INCREMENT PRIMARY KEY,
                    username VARCHAR(50) UNIQUE NOT NULL,
                    email VARCHAR(100) UNIQUE NOT NULL,
                    password VARCHAR(255) NOT NULL,
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
                )
            `);

            // Create rooms table
            db.query(`
                CREATE TABLE IF NOT EXISTS rooms (
                    id INT AUTO_INCREMENT PRIMARY KEY,
                    name VARCHAR(100) NOT NULL,
                    created_by INT,
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    FOREIGN KEY (created_by) REFERENCES users(id)
                )
            `);

            // Create room_members table
            db.query(`
                CREATE TABLE IF NOT EXISTS room_members (
                    id INT AUTO_INCREMENT PRIMARY KEY,
                    room_id INT,
                    user_id INT,
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE CASCADE,
                    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
                    UNIQUE KEY unique_room_user (room_id, user_id)
                )
            `);

            // Create messages table
            db.query(`
                CREATE TABLE IF NOT EXISTS messages (
                    id INT AUTO_INCREMENT PRIMARY KEY,
                    room_id INT NOT NULL,
                    user_id INT NOT NULL,
                    content TEXT NOT NULL,
                    reply_to_message_id INT NULL,
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                    FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE CASCADE,
                    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
                    FOREIGN KEY (reply_to_message_id) REFERENCES messages(id) ON DELETE SET NULL
                )
            `);

            // Add reply_to_message_id column if it doesn't exist
            db.query(`
                ALTER TABLE messages 
                ADD COLUMN reply_to_message_id INT NULL 
                AFTER content
            `, (err) => {
                if (err && !err.message.includes('Duplicate column name')) {
                    console.log('Column reply_to_message_id already exists or could not be added');
                }
            });

            // Add foreign key constraint if it doesn't exist
            db.query(`
                ALTER TABLE messages 
                ADD CONSTRAINT fk_reply_to_message 
                FOREIGN KEY (reply_to_message_id) REFERENCES messages(id) 
                ON DELETE SET NULL
            `, (err) => {
                if (err && !err.message.includes('Duplicate key name')) {
                    console.log('Foreign key constraint already exists or could not be added');
                }
            });

            console.log('Database tables initialized successfully');
        };

        createTables();
    } catch (error) {
        console.error('Database initialization error:', error);
    }
};

module.exports = { db, initDatabase };
