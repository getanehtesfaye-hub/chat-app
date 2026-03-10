# Realtime Chat Web Application

A full-stack realtime chat application built with React, Node.js, Express, MySQL, and Socket.IO.

## Features

- User registration and authentication
- Create and join chat rooms
- Realtime messaging with Socket.IO
- Online users tracking
- Typing indicators
- Message history stored in database
- Responsive and modern UI

## Tech Stack

### Frontend
- React 18
- React Router
- Socket.IO Client
- Axios
- CSS3

### Backend
- Node.js
- Express.js
- Socket.IO
- MySQL
- JWT Authentication
- bcryptjs

## Project Structure

```
chat-web-application/
├── backend/
│   ├── config/
│   │   └── database.js
│   ├── middleware/
│   │   └── auth.js
│   ├── routes/
│   │   ├── auth.js
│   │   └── rooms.js
│   ├── package.json
│   ├── server.js
│   ├── .env
│   └── database.sql
├── frontend/
│   ├── src/
│   │   ├── contexts/
│   │   │   ├── AuthContext.js
│   │   │   └── SocketContext.js
│   │   ├── pages/
│   │   │   ├── Login.js
│   │   │   ├── Register.js
│   │   │   └── Chat.js
│   │   ├── App.js
│   │   └── App.css
│   └── package.json
└── README.md
```

## Setup Instructions

### Prerequisites
- Node.js (v14 or higher)
- MySQL Server
- npm or yarn

### Database Setup

1. Create a MySQL database named `chat_app`
2. Run the SQL script to create tables:

```sql
-- Run the backend/database.sql file in your MySQL client
```

### Backend Setup

1. Navigate to the backend directory:
```bash
cd backend
```

2. Install dependencies:
```bash
npm install
```

3. Configure environment variables in `.env`:
```env
DB_HOST=localhost
DB_USER=root
DB_PASSWORD=your_mysql_password
DB_NAME=chat_app
JWT_SECRET=your_jwt_secret_key_here
PORT=3001
```

4. Start the backend server:
```bash
npm start
# or for development with nodemon
npm run dev
```

The backend server will run on `http://localhost:3001`

### Frontend Setup

1. Navigate to the frontend directory:
```bash
cd frontend
```

2. Install dependencies:
```bash
npm install
```

3. Start the React development server:
```bash
npm start
```

The frontend will run on `http://localhost:3000`

## Usage

1. Open your browser and navigate to `http://localhost:3000`
2. Register a new account or login with existing credentials
3. Create a new chat room or join existing rooms
4. Start chatting in real-time!

## API Endpoints

### Authentication
- `POST /api/auth/register` - Register a new user
- `POST /api/auth/login` - Login user

### Rooms
- `GET /api/rooms` - Get all rooms
- `POST /api/rooms` - Create a new room
- `POST /api/rooms/:roomId/join` - Join a room
- `GET /api/rooms/:roomId/messages` - Get room messages
- `GET /api/rooms/user/rooms` - Get user's rooms

## Socket.IO Events

### Client to Server
- `authenticate` - Authenticate with JWT token
- `join-room` - Join a chat room
- `send-message` - Send a message
- `typing` - User is typing
- `stop-typing` - User stopped typing

### Server to Client
- `receive-message` - Receive a new message
- `user-joined` - User joined the room
- `user-left` - User left the room
- `online-users` - Updated list of online users
- `user-typing` - User is typing
- `user-stop-typing` - User stopped typing

## Contributing

1. Fork the repository
2. Create a feature branch
3. Make your changes
4. Test thoroughly
5. Submit a pull request

## License

This project is licensed under the MIT License.
