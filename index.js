const { default: makeWASocket, useMultiFileAuthState, fetchLatestBaileysVersion, DisconnectReason } = require('@whiskeysockets/baileys');
const pino = require('pino');
const express = require('express');
const fs = require('fs');

const app = express();
const PORT = process.env.PORT || 3000;

// ✅ YOUR BOT'S PHONE NUMBER (Formatted for Kenya: 254 + 790029415)
const BOT_NUMBER = '254790029415'; 
const FOOTER = '\n\n━━━━━━━━━━━━━━\n⚡ *_Powered by LAYYON FX bot_*';

app.get('/', (req, res) => res.send('LAYYON FX bot is online!'));
app.listen(PORT, '0.0.0.0', () => console.log(`Server listening on port ${PORT}`));

const messageCache = new Map();
let bannedUsers = fs.existsSync('./banned.json') ? JSON.parse(fs.readFileSync('./banned.json')) : [];

async function startBot() {
    const { state, saveCreds } = await useMultiFileAuthState('auth_info');
    const { version } = await fetchLatestBaileysVersion();

    const sock = makeWASocket({
        version,
        logger: pino({ level: 'silent' }),
        auth: state,
        browser: ['Ubuntu', 'Chrome', '20.0.04'],
        printQRInTerminal: false,
        syncFullHistory: false
    });

    if (!sock.authState.creds.registered) {
        setTimeout(async () => {
            try {
                const code = await sock.requestPairingCode(BOT_NUMBER);
                console.log(`\n🔑 YOUR WHATSAPP PAIRING CODE: ${code}\n`);
            } catch (err) {
                console.log('Pairing code error:', err.message);
            }
        }, 4000);
    }

    sock.ev.on('creds.update', saveCreds);

    // ✅ RECONNECT HANDLER (Fixes "Logging in... Something went wrong")
    sock.ev.on('connection.update', (update) => {
        const { connection, lastDisconnect } = update;
        if (connection === 'close') {
            const statusCode = lastDisconnect?.error?.output?.statusCode;
            console.log('Connection closed, status:', statusCode);
            if (statusCode !== DisconnectReason.loggedOut) {
                startBot();
            }
        } else if (connection === 'open') {
            console.log('✅ LAYYON FX BOT CONNECTED SUCCESSFULLY!');
        }
    });

    sock.ev.on('messages.upsert', async ({ messages }) => {
        const msg = messages[0];
        if (!msg.message) return;

        const from = msg.key.remoteJid;
        const msgId = msg.key.id;
        const isMe = msg.key.fromMe;
        const sender = msg.key.participant || from;

        // Anti-Delete Cache
        if (!msg.message.protocolMessage && from !== 'status@broadcast') {
            messageCache.set(msgId, msg);
            setTimeout(() => messageCache.delete(msgId), 24 * 60 * 60 * 1000);
        }

        // Detect Deleted Messages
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

        if (bannedUsers.includes(sender) && !isMe) return;

        const body = msg.message?.conversation || msg.message?.extendedTextMessage?.text || '';
        const command = body.trim().split(' ')[0].toLowerCase();

        if (command === '.menu') {
            await sock.sendMessage(from, {
                text: `🤖 *LAYYON FX BOT MENU*\n\n• *.menu* - Show commands\n• *.ping* - Check bot speed\n• *.ban @user* - Ban user (Owner)${FOOTER}`
            });
        }

        if (command === '.ping') {
            await sock.sendMessage(from, { text: `⚡ *Bot is active and fast!*${FOOTER}` });
        }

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
