const express = require('express');
const { db } = require('../config/database');
const { authenticateToken } = require('../middleware/auth');
const multer = require('multer');
const path = require('path');
const fs = require('fs');

const router = express.Router();

// Configure multer for file uploads
const storage = multer.diskStorage({
    destination: (req, file, cb) => {
        const uploadDir = 'uploads/';
        if (!fs.existsSync(uploadDir)) {
            fs.mkdirSync(uploadDir, { recursive: true });
        }
        cb(null, uploadDir);
    },
    filename: (req, file, cb) => {
        const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
        cb(null, uniqueSuffix + path.extname(file.originalname));
    }
});

const upload = multer({
    storage: storage,
    limits: {
        fileSize: 5 * 1024 * 1024 // 5MB limit
    },
    fileFilter: (req, file, cb) => {
        // Allow common file types
        const allowedTypes = /jpeg|jpg|png|gif|pdf|doc|docx|txt|zip|mp3|mp4/;
        const extname = allowedTypes.test(path.extname(file.originalname).toLowerCase());
        const mimetype = allowedTypes.test(file.mimetype);

        if (mimetype && extname) {
            return cb(null, true);
        } else {
            cb(new Error('Invalid file type'));
        }
    }
});

// Get all available rooms (both joined and available to join)
router.get('/', authenticateToken, (req, res) => {
    const userId = req.user.id;
    console.log('Fetching rooms for user:', userId);
    
    const getRooms = `
        SELECT r.*, u.username as creator_name,
               CASE WHEN rm.user_id IS NOT NULL THEN true ELSE false END as is_member
        FROM rooms r 
        LEFT JOIN users u ON r.created_by = u.id
        LEFT JOIN room_members rm ON r.id = rm.room_id AND rm.user_id = ?
        ORDER BY r.created_at DESC
    `;
    
    db.query(getRooms, [userId], (err, results) => {
        if (err) {
            console.error('Database error:', err);
            return res.status(500).json({ message: 'Database error' });
        }
        console.log('Rooms query results:', results);
        res.json(results);
    });
});

// Create a new room
router.post('/', authenticateToken, (req, res) => {
    const { name } = req.body;
    const userId = req.user.id;

    if (!name) {
        return res.status(400).json({ message: 'Room name is required' });
    }

    const createRoom = 'INSERT INTO rooms (name, created_by) VALUES (?, ?)';
    db.query(createRoom, [name, userId], (err, result) => {
        if (err) {
            return res.status(500).json({ message: 'Database error' });
        }

        // Add creator as room member
        const addMember = 'INSERT INTO room_members (room_id, user_id) VALUES (?, ?)';
        db.query(addMember, [result.insertId, userId], (err) => {
            if (err) {
                return res.status(500).json({ message: 'Database error' });
            }

            res.status(201).json({
                id: result.insertId,
                name,
                created_by: userId,
                message: 'Room created successfully'
            });
        });
    });
});

// Join a room
router.post('/:roomId/join', authenticateToken, (req, res) => {
    const roomId = req.params.roomId;
    const userId = req.user.id;
    console.log(`User ${userId} attempting to join room ${roomId}`);

    // Check if room exists
    const checkRoom = 'SELECT * FROM rooms WHERE id = ?';
    db.query(checkRoom, [roomId], (err, roomResults) => {
        if (err) {
            console.error('Database error checking room:', err);
            return res.status(500).json({ message: 'Database error' });
        }

        if (roomResults.length === 0) {
            console.log('Room not found:', roomId);
            return res.status(404).json({ message: 'Room not found' });
        }

        // Check if user is already a member
        const checkMember = 'SELECT * FROM room_members WHERE room_id = ? AND user_id = ?';
        db.query(checkMember, [roomId, userId], (err, memberResults) => {
            if (err) {
                console.error('Database error checking membership:', err);
                return res.status(500).json({ message: 'Database error' });
            }

            if (memberResults.length > 0) {
                console.log('User already a member of room:', roomId);
                return res.status(400).json({ message: 'Already a member of this room' });
            }

            // Add user to room
            const joinRoom = 'INSERT INTO room_members (room_id, user_id) VALUES (?, ?)';
            db.query(joinRoom, [roomId, userId], (err) => {
                if (err) {
                    console.error('Database error joining room:', err);
                    return res.status(500).json({ message: 'Database error' });
                }

                console.log(`User ${userId} successfully joined room ${roomId}`);
                res.json({ message: 'Joined room successfully' });
            });
        });
    });
});

// Search rooms (all rooms, not just user's rooms)
router.get('/search', authenticateToken, (req, res) => {
    const { query } = req.query;
    const userId = req.user.id;

    if (!query) {
        return res.status(400).json({ message: 'Search query is required' });
    }

    const searchRooms = `
        SELECT r.*, u.username as creator_name,
               CASE WHEN rm.user_id IS NOT NULL THEN true ELSE false END as is_member
        FROM rooms r 
        LEFT JOIN users u ON r.created_by = u.id
        LEFT JOIN room_members rm ON r.id = rm.room_id AND rm.user_id = ?
        WHERE r.name LIKE ?
        ORDER BY r.created_at DESC
        LIMIT 20
    `;
    
    db.query(searchRooms, [userId, `%${query}%`], (err, results) => {
        if (err) {
            return res.status(500).json({ message: 'Database error' });
        }
        res.json(results);
    });
});

// Upload file to room
router.post('/:roomId/upload', authenticateToken, upload.single('file'), (req, res) => {
    const roomId = req.params.roomId;
    const userId = req.user.id;

    console.log('File upload request:', { roomId, userId, file: req.file });

    if (!req.file) {
        console.log('No file uploaded');
        return res.status(400).json({ message: 'No file uploaded' });
    }

    // Check if user is a member of the room
    const checkMember = 'SELECT * FROM room_members WHERE room_id = ? AND user_id = ?';
    db.query(checkMember, [roomId, userId], (err, memberResults) => {
        if (err) {
            console.error('Database error checking membership:', err);
            // Clean up uploaded file if database error
            try {
                fs.unlinkSync(req.file.path);
            } catch (unlinkErr) {
                console.error('Error cleaning up file:', unlinkErr);
            }
            return res.status(500).json({ message: 'Database error' });
        }

        if (memberResults.length === 0) {
            console.log('User not a member of room:', roomId);
            // Clean up uploaded file if not a member
            try {
                fs.unlinkSync(req.file.path);
            } catch (unlinkErr) {
                console.error('Error cleaning up file:', unlinkErr);
            }
            return res.status(403).json({ message: 'Not a member of this room' });
        }

        // Create file message
        const fileUrl = `/uploads/${req.file.filename}`;
        const messageContent = `📎 Shared a file: ${req.file.originalname}`;
        
        // Try to insert with file columns, fallback to basic insert if columns don't exist
        const insertMessageWithFiles = 'INSERT INTO messages (room_id, user_id, content, file_url, file_name, file_size) VALUES (?, ?, ?, ?, ?, ?)';
        const insertMessageBasic = 'INSERT INTO messages (room_id, user_id, content) VALUES (?, ?, ?)';
        
        const insertValues = [roomId, userId, messageContent, fileUrl, req.file.originalname, req.file.size];

        db.query(insertMessageWithFiles, insertValues, (err, result) => {
            if (err) {
                console.error('Database error inserting message with files:', err);
                
                // Try basic insert without file columns
                db.query(insertMessageBasic, [roomId, userId, messageContent], (err2, result2) => {
                    if (err2) {
                        console.error('Database error inserting basic message:', err2);
                        // Clean up uploaded file if database insert fails
                        try {
                            fs.unlinkSync(req.file.path);
                        } catch (unlinkErr) {
                            console.error('Error cleaning up file:', unlinkErr);
                        }
                        return res.status(500).json({ message: 'Database error' });
                    }

                    const messageData = {
                        id: result2.insertId,
                        room_id: roomId,
                        user_id: userId,
                        content: messageContent,
                        file_url: fileUrl,
                        file_name: req.file.originalname,
                        file_size: req.file.size,
                        username: req.user.username,
                        created_at: new Date()
                    };

                    // Emit to room via Socket.IO
                    const io = req.app.get('io');
                    if (io) {
                        io.to(roomId).emit('receive-message', messageData);
                    }

                    res.json({
                        message: 'File uploaded successfully',
                        file: {
                            url: fileUrl,
                            name: req.file.originalname,
                            size: req.file.size
                        }
                    });
                });
            } else {
                const messageData = {
                    id: result.insertId,
                    room_id: roomId,
                    user_id: userId,
                    content: messageContent,
                    file_url: fileUrl,
                    file_name: req.file.originalname,
                    file_size: req.file.size,
                    username: req.user.username,
                    created_at: new Date()
                };

                // Emit to room via Socket.IO
                const io = req.app.get('io');
                if (io) {
                    io.to(roomId).emit('receive-message', messageData);
                }

                res.json({
                    message: 'File uploaded successfully',
                    file: {
                        url: fileUrl,
                        name: req.file.originalname,
                        size: req.file.size
                    }
                });
            }
        });
    });
});

// Edit message
router.put('/messages/:messageId', authenticateToken, (req, res) => {
    const messageId = req.params.messageId;
    const userId = req.user.id;
    const { content } = req.body;

    if (!content || !content.trim()) {
        return res.status(400).json({ message: 'Message content is required' });
    }

    // Check if user owns the message
    const checkOwnership = 'SELECT m.*, r.created_by as room_creator FROM messages m JOIN rooms r ON m.room_id = r.id WHERE m.id = ?';
    db.query(checkOwnership, [messageId], (err, results) => {
        if (err) {
            return res.status(500).json({ message: 'Database error' });
        }

        if (results.length === 0) {
            return res.status(404).json({ message: 'Message not found' });
        }

        const message = results[0];
        if (message.user_id !== userId) {
            return res.status(403).json({ message: 'Only message sender can edit this message' });
        }

        // Update message
        const updateMessage = 'UPDATE messages SET content = ?, updated_at = NOW() WHERE id = ?';
        db.query(updateMessage, [content.trim(), messageId], (err) => {
            if (err) {
                return res.status(500).json({ message: 'Database error' });
            }

            const updatedMessage = {
                id: messageId,
                content: content.trim(),
                updated_at: new Date(),
                user_id: userId,
                room_id: message.room_id,
                username: req.user.username
            };

            // Broadcast edit to room via Socket.IO
            const io = req.app.get('io');
            if (io) {
                io.to(message.room_id).emit('message-edited', updatedMessage);
            }

            res.json({
                message: 'Message updated successfully',
                message: updatedMessage
            });
        });
    });
});

// Delete message
router.delete('/messages/:messageId', authenticateToken, (req, res) => {
    const messageId = req.params.messageId;
    const userId = req.user.id;

    // Check if user is room owner
    const checkOwnership = 'SELECT m.*, r.created_by as room_creator FROM messages m JOIN rooms r ON m.room_id = r.id WHERE m.id = ?';
    db.query(checkOwnership, [messageId], (err, results) => {
        if (err) {
            return res.status(500).json({ message: 'Database error' });
        }

        if (results.length === 0) {
            return res.status(404).json({ message: 'Message not found' });
        }

        const message = results[0];
        if (message.room_creator !== userId) {
            return res.status(403).json({ message: 'Only room owner can delete messages' });
        }

        // Delete message
        const deleteMessage = 'DELETE FROM messages WHERE id = ?';
        db.query(deleteMessage, [messageId], (err) => {
            if (err) {
                return res.status(500).json({ message: 'Database error' });
            }

            // Broadcast deletion to room via Socket.IO
            const io = req.app.get('io');
            if (io) {
                io.to(message.room_id).emit('message-deleted', { messageId });
            }

            res.json({ message: 'Message deleted successfully' });
        });
    });
});

// Remove member from room
router.delete('/:roomId/members/:userId', authenticateToken, (req, res) => {
    const roomId = req.params.roomId;
    const targetUserId = req.params.userId;
    const requesterId = req.user.id;

    // Check if requester is room owner
    const checkOwnership = 'SELECT created_by FROM rooms WHERE id = ?';
    db.query(checkOwnership, [roomId], (err, results) => {
        if (err) {
            return res.status(500).json({ message: 'Database error' });
        }

        if (results.length === 0) {
            return res.status(404).json({ message: 'Room not found' });
        }

        const room = results[0];
        if (room.created_by !== requesterId) {
            return res.status(403).json({ message: 'Only room owner can remove members' });
        }

        // Cannot remove room owner
        if (parseInt(targetUserId) === room.created_by) {
            return res.status(400).json({ message: 'Cannot remove room owner from room' });
        }

        // Remove member
        const removeMember = 'DELETE FROM room_members WHERE room_id = ? AND user_id = ?';
        db.query(removeMember, [roomId, targetUserId], (err) => {
            if (err) {
                return res.status(500).json({ message: 'Database error' });
            }

            // Get removed user info for Socket.IO
            const getUserInfo = 'SELECT username FROM users WHERE id = ?';
            db.query(getUserInfo, [targetUserId], (err, userResults) => {
                if (err || userResults.length === 0) {
                    return res.json({ message: 'Member removed successfully' });
                }

                const removedUser = userResults[0];

                // Broadcast removal to room via Socket.IO
                const io = req.app.get('io');
                if (io) {
                    io.to(roomId).emit('member-removed', {
                        userId: targetUserId,
                        username: removedUser.username,
                        roomId: roomId
                    });
                }

                res.json({ 
                    message: 'Member removed successfully',
                    removedUser: {
                        id: targetUserId,
                        username: removedUser.username
                    }
                });
            });
        });
    });
});

// Get room members (for owner to manage)
router.get('/:roomId/members', authenticateToken, (req, res) => {
    const roomId = req.params.roomId;
    const userId = req.user.id;

    console.log(`Fetching members for room ${roomId} by user ${userId}`);

    // Check if user is room owner
    const checkOwnership = 'SELECT created_by FROM rooms WHERE id = ?';
    db.query(checkOwnership, [roomId], (err, results) => {
        if (err) {
            console.error('Database error checking room ownership:', err);
            return res.status(500).json({ message: 'Database error' });
        }

        console.log('Room ownership check results:', results);

        if (results.length === 0) {
            console.log('Room not found:', roomId);
            return res.status(404).json({ message: 'Room not found' });
        }

        const room = results[0];
        console.log('Room owner:', room.created_by, 'Requester:', userId);
        
        if (room.created_by !== userId) {
            console.log('User is not room owner');
            return res.status(403).json({ message: 'Only room owner can view members' });
        }

        // Get all members
        const getMembers = `
            SELECT u.id, u.username, rm.created_at as joined_at,
                   CASE WHEN u.id = r.created_by THEN true ELSE false END as is_owner
            FROM users u
            JOIN room_members rm ON u.id = rm.user_id
            JOIN rooms r ON rm.room_id = r.id
            WHERE rm.room_id = ?
            ORDER BY rm.created_at ASC
        `;
        
        db.query(getMembers, [roomId], (err, memberResults) => {
            if (err) {
                console.error('Database error fetching members:', err);
                return res.status(500).json({ message: 'Database error' });
            }

            console.log('Members found:', memberResults);
            res.json(memberResults);
        });
    });
});

// Serve uploaded files
router.get('/uploads/:filename', (req, res) => {
    const filename = req.params.filename;
    const filePath = path.join(__dirname, '..', 'uploads', filename);
    
    if (fs.existsSync(filePath)) {
        res.sendFile(filePath);
    } else {
        res.status(404).json({ message: 'File not found' });
    }
});

// Get room messages
router.get('/:roomId/messages', authenticateToken, (req, res) => {
    const roomId = req.params.roomId;

    // Check if user is a member of the room
    const checkMember = 'SELECT * FROM room_members WHERE room_id = ? AND user_id = ?';
    db.query(checkMember, [roomId, req.user.id], (err, memberResults) => {
        if (err) {
            return res.status(500).json({ message: 'Database error' });
        }

        if (memberResults.length === 0) {
            return res.status(403).json({ message: 'Not a member of this room' });
        }

        // Get messages
        const getMessages = `
            SELECT m.*, u.username 
            FROM messages m 
            LEFT JOIN users u ON m.user_id = u.id 
            WHERE m.room_id = ? 
            ORDER BY m.created_at ASC
        `;
        
        db.query(getMessages, [roomId], (err, results) => {
            if (err) {
                return res.status(500).json({ message: 'Database error' });
            }
            res.json(results);
        });
    });
});

// Get user's rooms
router.get('/user/rooms', authenticateToken, (req, res) => {
    const userId = req.user.id;

    const getUserRooms = `
        SELECT r.*, u.username as creator_name
        FROM rooms r
        INNER JOIN room_members rm ON r.id = rm.room_id
        LEFT JOIN users u ON r.created_by = u.id
        WHERE rm.user_id = ?
        ORDER BY r.created_at DESC
    `;

    db.query(getUserRooms, [userId], (err, results) => {
        if (err) {
            return res.status(500).json({ message: 'Database error' });
        }
        res.json(results);
    });
});

module.exports = router;
