const express = require('express');
const http = require('http');
const socketIo = require('socket.io');
const cors = require('cors');
const db = require('./config/database');
require('dotenv').config();

const app = express();
const server = http.createServer(app);
const io = socketIo(server, {
    cors: {
        origin: "http://localhost:3000",
        methods: ["GET", "POST"]
    }
});

// Middleware
app.use(cors());
app.use(express.json());
app.use('/uploads', express.static('uploads'));

// Routes
const authRoutes = require('./routes/auth');
const roomRoutes = require('./routes/rooms');

// Pass io to routes
app.use((req, res, next) => {
    req.io = io;
    next();
});

app.use('/api/auth', authRoutes);
app.use('/api/rooms', roomRoutes);

// Store online users
const onlineUsers = new Map();

// Socket.IO connection handling
io.on('connection', (socket) => {
    console.log('User connected:', socket.id);

    // User joins with their token
    socket.on('authenticate', (token) => {
        // Here you would verify the JWT token
        // For simplicity, we'll store the socket with the user info
        socket.on('join-room', (data) => {
            const { roomId, user } = data;
            
            // Join the room
            socket.join(roomId);
            
            // Store user info
            onlineUsers.set(socket.id, {
                userId: user.id,
                username: user.username,
                roomId: roomId
            });

            // Notify others in the room
            socket.to(roomId).emit('user-joined', {
                user: user,
                message: `${user.username} joined the room`
            });

            // Send updated online users list to room
            const roomUsers = Array.from(onlineUsers.values())
                .filter(u => u.roomId === roomId);
            io.to(roomId).emit('online-users', roomUsers);

            console.log(`${user.username} joined room ${roomId}`);
        });

        // Handle new messages
        socket.on('send-message', (data) => {
            const { roomId, message, user, replyToMessageId } = data;

            // Verify user is a member of the room before allowing message
            const checkMembership = 'SELECT * FROM room_members WHERE room_id = ? AND user_id = ?';
            db.query(checkMembership, [roomId, user.id], (err, memberResults) => {
                if (err) {
                    console.error('Database error checking membership:', err);
                    return;
                }

                if (memberResults.length === 0) {
                    console.log(`User ${user.username} attempted to send message to room ${roomId} but is not a member`);
                    return;
                }

                // Save message to database
                const insertMessage = 'INSERT INTO messages (room_id, user_id, content, reply_to_message_id) VALUES (?, ?, ?, ?)';
                db.query(insertMessage, [roomId, user.id, message, replyToMessageId || null], (err, result) => {
                    if (err) {
                        console.error('Error saving message:', err);
                        return;
                    }

                    // Get the full message with reply information
                    const getMessageQuery = `
                        SELECT 
                            m.id,
                            m.content,
                            m.reply_to_message_id,
                            m.created_at,
                            u.username,
                            u.id as user_id,
                            reply_msg.content as reply_content,
                            reply_msg.username as reply_username
                        FROM messages m
                        JOIN users u ON m.user_id = u.id
                        LEFT JOIN (
                            SELECT 
                                m_inner.id,
                                m_inner.content,
                                u_inner.username
                            FROM messages m_inner
                            JOIN users u_inner ON m_inner.user_id = u_inner.id
                        ) reply_msg ON m.reply_to_message_id = reply_msg.id
                        WHERE m.id = ?
                    `;
                    
                    db.query(getMessageQuery, [result.insertId], (err, messageResults) => {
                        if (err) {
                            console.error('Error fetching message details:', err);
                            return;
                        }

                        const messageData = messageResults[0];

                        // Broadcast message to room
                        io.to(roomId).emit('receive-message', messageData);
                    });
                });
            });
        });

        socket.on('edit-message', (data) => {
            const { messageId, content, user } = data;
            
            // Verify user is a member of the room
            const checkMembership = 'SELECT * FROM room_members WHERE room_id = (SELECT room_id FROM messages WHERE id = ?) AND user_id = ?';
            db.query(checkMembership, [messageId, user.id], (err, memberResults) => {
                if (err || memberResults.length === 0) {
                    return; // Silently ignore if not a member
                }
                
                // Verify user owns the message
                const checkOwnership = 'SELECT user_id FROM messages WHERE id = ?';
                db.query(checkOwnership, [messageId], (err, ownerResults) => {
                    if (err || ownerResults.length === 0) {
                        return; // Silently ignore if message not found
                    }
                    
                    if (ownerResults[0].user_id !== user.id) {
                        return; // Silently ignore if not owner
                    }
                    
                    // Update message
                    const updateMessage = 'UPDATE messages SET content = ?, updated_at = NOW() WHERE id = ?';
                    db.query(updateMessage, [content, messageId], (err) => {
                        if (err) {
                            console.error('Error updating message:', err);
                            return;
                        }
                        
                        const updatedMessage = {
                            id: messageId,
                            content: content,
                            updated_at: new Date(),
                            user_id: user.id,
                            username: user.username
                        };
                        
                        // Broadcast edit to room
                        const room = Array.from(onlineUsers.values()).find(u => u.userId === user.id);
                        if (room) {
                            io.to(room.roomId).emit('message-edited', updatedMessage);
                        }
                    });
                });
            });
        });

        socket.on('delete-message', (data) => {
            const { messageId, user } = data;
            
            // Verify user is a member of the room
            const checkMembership = 'SELECT * FROM room_members WHERE room_id = (SELECT room_id FROM messages WHERE id = ?) AND user_id = ?';
            db.query(checkMembership, [messageId, user.id], (err, memberResults) => {
                if (err || memberResults.length === 0) {
                    return; // Silently ignore if not a member
                }
                
                // Verify user is room owner
                const checkOwnership = 'SELECT m.room_id, r.created_by FROM messages m JOIN rooms r ON m.room_id = r.id WHERE m.id = ?';
                db.query(checkOwnership, [messageId], (err, ownerResults) => {
                    if (err || ownerResults.length === 0) {
                        return; // Silently ignore if message not found
                    }
                    
                    const roomData = ownerResults[0];
                    if (roomData.created_by !== user.id) {
                        return; // Silently ignore if not room owner
                    }
                    
                    // Delete message
                    const deleteMessage = 'DELETE FROM messages WHERE id = ?';
                    db.query(deleteMessage, [messageId], (err) => {
                        if (err) {
                            console.error('Error deleting message:', err);
                            return;
                        }
                        
                        // Broadcast deletion to room
                        io.to(roomData.room_id).emit('message-deleted', { messageId });
                    });
                });
            });
        });

        socket.on('remove-member', (data) => {
            const { roomId, userId, user } = data;
            
            // Verify user is room owner
            const checkOwnership = 'SELECT created_by FROM rooms WHERE id = ?';
            db.query(checkOwnership, [roomId], (err, results) => {
                if (err || results.length === 0) {
                    return; // Silently ignore if room not found
                }
                
                const room = results[0];
                if (room.created_by !== user.id) {
                    return; // Silently ignore if not room owner
                }
                
                // Cannot remove room owner
                if (parseInt(userId) === room.created_by) {
                    return; // Silently ignore if trying to remove owner
                }
                
                // Remove member
                const removeMember = 'DELETE FROM room_members WHERE room_id = ? AND user_id = ?';
                db.query(removeMember, [roomId, userId], (err) => {
                    if (err) {
                        console.error('Error removing member:', err);
                        return;
                    }
                    
                    // Get removed user info
                    const getUserInfo = 'SELECT username FROM users WHERE id = ?';
                    db.query(getUserInfo, [userId], (err, userResults) => {
                        if (err || userResults.length === 0) {
                            return;
                        }
                        
                        const removedUser = userResults[0];
                        
                        // Broadcast removal to room
                        io.to(roomId).emit('member-removed', {
                            userId: userId,
                            username: removedUser.username,
                            roomId: roomId
                        });
                        
                        // If removed user is online, disconnect them from room
                        const removedSocket = Array.from(onlineUsers.entries()).find(([socketId, userData]) => 
                            userData.userId === parseInt(userId) && userData.roomId === parseInt(roomId)
                        );
                        
                        if (removedSocket) {
                            io.to(removedSocket[0]).emit('kicked-from-room', {
                                roomId: roomId,
                                message: `You have been removed from the room by the owner`
                            });
                        }
                    });
                });
            });
        });
        socket.on('typing', (data) => {
            const { roomId, user } = data;
            
            // Verify user is a member of the room
            const checkMembership = 'SELECT * FROM room_members WHERE room_id = ? AND user_id = ?';
            db.query(checkMembership, [roomId, user.id], (err, memberResults) => {
                if (err || memberResults.length === 0) {
                    return; // Silently ignore if not a member
                }
                socket.to(roomId).emit('user-typing', { username: user.username });
            });
        });

        socket.on('stop-typing', (data) => {
            const { roomId, user } = data;
            
            // Verify user is a member of the room
            const checkMembership = 'SELECT * FROM room_members WHERE room_id = ? AND user_id = ?';
            db.query(checkMembership, [roomId, user.id], (err, memberResults) => {
                if (err || memberResults.length === 0) {
                    return; // Silently ignore if not a member
                }
                socket.to(roomId).emit('user-stop-typing', { username: user.username });
            });
        });
    });

    // Handle disconnection
    socket.on('disconnect', () => {
        const user = onlineUsers.get(socket.id);
        if (user) {
            // Notify room that user left
            socket.to(user.roomId).emit('user-left', {
                username: user.username,
                message: `${user.username} left the room`
            });

            // Remove from online users
            onlineUsers.delete(socket.id);

            // Send updated online users list
            const roomUsers = Array.from(onlineUsers.values())
                .filter(u => u.roomId === user.roomId);
            io.to(user.roomId).emit('online-users', roomUsers);
        }

        console.log('User disconnected:', socket.id);
    });
});

// Initialize database
const { initDatabase } = require('./config/database');
initDatabase();

const PORT = process.env.PORT || 3001;
server.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
});
