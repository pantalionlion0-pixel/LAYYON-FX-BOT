const { default: makeWASocket, useMultiFileAuthState, fetchLatestBaileysVersion } = require('@whiskeysockets/baileys');
const pino = require('pino');
const express = require('express');
const fs = require('fs');

const app = express();
const PORT = process.env.PORT || 3000;

// 👇 PUT YOUR BOT'S PHONE NUMBER HERE (Country code + number, no + sign)
const BOT_NUMBER = '254790029415'; 
const FOOTER = '\n\n━━━━━━━━━━━━━━\n⚡ *_Powered by LAYYON FX bot_*';

// Simple web server so Render keeps your bot running
app.get('/', (req, res) => res.send('LAYYON FX bot is online!'));
app.listen(PORT, () => console.log(`Server listening on port ${PORT}`));

// Storage for Anti-Delete & Banned Users
const messageCache = new Map();
let bannedUsers = fs.existsSync('./banned.json') ? JSON.parse(fs.readFileSync('./banned.json')) : [];

async function startBot() {
    const { state, saveCreds } = await useMultiFileAuthState('auth_info');
    const { version } = await fetchLatestBaileysVersion();

    const sock = makeWASocket({
        version,
        logger: pino({ level: 'silent' }),
        auth: state,
        printQRInTerminal: false
    });

    // Generate 8-digit Pairing Code if not logged in yet
    if (!sock.authState.creds.registered) {
        setTimeout(async () => {
            const code = await sock.requestPairingCode(BOT_NUMBER);
            console.log(`\n🔑 YOUR WHATSAPP PAIRING CODE: ${code}\n`);
        }, 3000);
    }

    sock.ev.on('creds.update', saveCreds);

    sock.ev.on('messages.upsert', async ({ messages }) => {
        const msg = messages[0];
        if (!msg.message) return;

        const from = msg.key.remoteJid;
        const msgId = msg.key.id;
        const isMe = msg.key.fromMe;
        const sender = msg.key.participant || from;

        // 1. SAVE MESSAGES FOR ANTI-DELETE
        if (!msg.message.protocolMessage && from !== 'status@broadcast') {
            messageCache.set(msgId, msg);
            setTimeout(() => messageCache.delete(msgId), 24 * 60 * 60 * 1000);
        }

        // 2. DETECT & RECOVER DELETED MESSAGES
        const protocolMsg = msg.message?.protocolMessage;
        if (protocolMsg && protocolMsg.type === 0) {
            const cachedMsg = messageCache.get(protocolMsg.key.id);
            if (cachedMsg) {
                const delSender = cachedMsg.key.participant || cachedMsg.key.remoteJid;
                const delText = cachedMsg.message?.conversation || cachedMsg.message?.extendedTextMessage?.text || '[Media]';
                await sock.sendMessage(from, {
                    text: `🕵️ *ANTI-DELETE*\n👤 *From:* @${delSender.split('@')[0]}\n💬 *Message:* ${delText}${FOOTER}`,
                    mentions: [delSender]
                });
            }
            return;
        }

        // Ignore banned users
        if (bannedUsers.includes(sender) && !isMe) return;

        // Read incoming text
        const body = msg.message?.conversation || msg.message?.extendedTextMessage?.text || '';
        const command = body.trim().split(' ')[0].toLowerCase();

        // 3. .MENU COMMAND
        if (command === '.menu') {
            await sock.sendMessage(from, {
                text: `🤖 *LAYYON FX BOT MENU*\n\n• *.menu* - Show commands\n• *.ping* - Check bot speed\n• *.ban @user* - Ban user (Owner)${FOOTER}`
            });
        }

        // 4. .PING COMMAND
        if (command === '.ping') {
            await sock.sendMessage(from, { text: `⚡ *Bot is active and fast!*${FOOTER}` });
        }

        // 5. .BAN COMMAND (Owner/Bot number only)
        if (command === '.ban' && isMe) {
            const target = msg.message?.extendedTextMessage?.contextInfo?.mentionedJid?.[0] || 
                           msg.message?.extendedTextMessage?.contextInfo?.participant;
            if (!target) return sock.sendMessage(from, { text: '⚠️ Reply to or tag a user to ban.' });
            
            bannedUsers.push(target);
            fs.writeFileSync('./banned.json', JSON.stringify(bannedUsers));
            await sock.sendMessage(from, {
                text: `🚫 *@${target.split('@')[0]}* has been banned.${FOOTER}`,
                mentions: [target]
            });
        }
    });
}

startBot();
