const { 
    default: makeWASocket, 
    useMultiFileAuthState, 
    DisconnectReason, 
    fetchLatestBaileysVersion,
    generateWAMessageFromContent, 
    proto 
} = require("@whiskeysockets/baileys")
const pino = require('pino')
const fs = require('fs')
const yts = require('yt-search')
const ytdl = require('ytdl-core')

// Banco de Dados Simples
if (!fs.existsSync('./database.json')) fs.writeFileSync('./database.json', JSON.stringify({}))
let db = JSON.parse(fs.readFileSync('./database.json', 'utf-8'))
const saveDB = () => fs.writeFileSync('./database.json', JSON.stringify(db, null, 2))

async function startLeviata() {
    const { state, saveCreds } = await useMultiFileAuthState('auth_leviata')
    const conn = makeWASocket({
        logger: pino({ level: 'silent' }),
        printQRInTerminal: true,
        auth: state,
        defaultQueryTimeoutMs: undefined
    })

    conn.ev.on('creds.update', saveCreds)

    // --- EVENTOS DE GRUPO (BOAS-VINDAS / SAÍDA) ---
    conn.ev.on('group-participants.update', async (anu) => {
        const metadata = await conn.groupMetadata(anu.id)
        for (let num of anu.participants) {
            let user = num.split('@')[0]
            if (anu.action == 'add') {
                conn.sendMessage(anu.id, { 
                    text: `Olá @${user}! Bem-vindo ao Leviatã. 🌊\n\n📌 *REGRAS:* Leia a descrição do grupo.\n📸 *APRESENTAÇÃO:* Mande uma foto (visualização única), sua idade, nome e cidade!`,
                    mentions: [num]
                })
            } else if (anu.action == 'remove') {
                conn.sendMessage(anu.id, { 
                    text: `@${user} foi embora... sentiremos saudades (porra nenhuma, vamos falar mal 😈)`,
                    mentions: [num]
                })
            }
        }
    })

    // --- PROCESSAMENTO DE MENSAGENS ---
    conn.ev.on('messages.upsert', async chatUpdate => {
        try {
            const mek = chatUpdate.messages[0]
            if (!mek.message || mek.key.fromMe) return
            
            const from = mek.key.remoteJid
            const type = Object.keys(mek.message)[0]
            const body = (type === 'conversation') ? mek.message.conversation : (type === 'extendedTextMessage') ? mek.message.extendedTextMessage.text : ''
            
            const prefix = '!'
            const isCmd = body.startsWith(prefix)
            const command = isCmd ? body.slice(prefix.length).trim().split(/ +/).shift().toLowerCase() : ''
            const args = body.trim().split(/ +/).slice(1)
            const sender = mek.key.participant || mek.key.remoteJid
            const isGroup = from.endsWith('@g.us')

            // Verificações de Admin
            const groupMetadata = isGroup ? await conn.groupMetadata(from) : ''
            const participants = isGroup ? groupMetadata.participants : []
            const groupAdmins = participants.filter(v => v.admin !== null).map(v => v.id)
            const isBotAdmins = isGroup ? groupAdmins.includes(conn.user.id.split(':')[0] + '@s.whatsapp.net') : false
            const isAdmin = isGroup ? groupAdmins.includes(sender) : false

            // Inicializar Usuário no DB
            if (!db[sender]) db[sender] = { money: 100, preso: false, avisos: 0, ultima_vez: 0 }

            if (isCmd) {
                switch (command) {
                    // --- COMANDOS DE MEMBROS (INTERAÇÃO) ---
                    case 'tapa':
                        conn.sendMessage(from, { text: `👋 @${sender.split('@')[0]} deu um tapa em ${args.join(' ') || 'alguém'}!`, mentions: [sender] })
                        break;
                    case 'beijo':
                        conn.sendMessage(from, { text: `💋 @${sender.split('@')[0]} mandou um beijão para ${args.join(' ')}!`, mentions: [sender] })
                        break;
                    case 'chances':
                        conn.sendMessage(from, { text: `🔮 As chances de *${args.join(' ')}* são de ${Math.floor(Math.random() * 100)}%` })
                        break;
                    case 'transar':
                        conn.sendMessage(from, { text: `🔥 Potência do ato com ${args.join(' ')}: ${Math.floor(Math.random() * 100)}%` })
                        break;

                    // --- ECONOMIA & RPG ---
                    case 'carteira':
                        conn.sendMessage(from, { text: `💰 *BANCO LEVIATÃ*\n\n💵 Saldo: R$${db[sender].money}\n⚖️ Status: ${db[sender].preso ? 'Preso ⛓️' : 'Livre 🕊️'}` })
                        break;
                    case 'trabalhar':
                        if (db[sender].preso) return conn.sendMessage(from, { text: "❌ Você está preso e não pode trabalhar!" })
                        let ganho = Math.floor(Math.random() * 150) + 50
                        db[sender].money += ganho
                        saveDB()
                        conn.sendMessage(from, { text: `⚒️ Você trabalhou como minerador e ganhou R$${ganho}!` })
                        break;
                    case 'roubar':
                        if (db[sender].preso) return conn.sendMessage(from, { text: "Você já está na cadeia!" })
                        if (Math.random() < 0.5) {
                            db[sender].preso = true
                            db[sender].money = Math.max(0, db[sender].money - 100)
                            conn.sendMessage(from, { text: "🚨 A POLÍCIA CHEGOU! Você foi preso e perdeu R$100 de fiança antecipada." })
                        } else {
                            let roubo = Math.floor(Math.random() * 400)
                            db[sender].money += roubo
                            conn.sendMessage(from, { text: `🥷 Sucesso! Você assaltou um mercado e levou R$${roubo}.` })
                        }
                        saveDB()
                        break;
                    case 'advogado':
                        if (!db[sender].preso) return conn.sendMessage(from, { text: "Você não está preso." })
                        if (db[sender].money < 500) return conn.sendMessage(from, { text: "O advogado custa R$500. Você está pobre demais para sair." })
                        db[sender].money -= 500
                        db[sender].preso = false
                        saveDB()
                        conn.sendMessage(from, { text: "⚖️ Você pagou o melhor advogado da cidade e está LIVRE!" })
                        break;

                    // --- MÚSICA ---
                    case 'tocar':
                        if (!args[0]) return conn.sendMessage(from, { text: "Ex: !tocar Linkin Park" })
                        let res = await yts(args.join(' '))
                        let video = res.videos[0]
                        conn.sendMessage(from, { text: `🎧 *Leviatã Player*\n\n📌 Título: ${video.title}\n⏳ Duração: ${video.timestamp}\n\n*Aguarde, enviando áudio...*` })
                        // Nota: O download real exige um buffer do ytdl-core.
                        break;

                    // --- COMANDOS ADM ---
                    case 'ban':
                        if (!isAdmin) return conn.sendMessage(from, { text: "❌ Apenas ADMs!" })
                        if (!isBotAdmins) return conn.sendMessage(from, { text: "❌ Eu preciso ser ADM!" })
                        let target = mek.message.extendedTextMessage?.contextInfo?.mentionedJid[0] || args[0]?.replace('@','') + '@s.whatsapp.net'
                        await conn.groupParticipantsUpdate(from, [target], "remove")
                        conn.sendMessage(from, { text: "Eliminado com sucesso. 💀" })
                        break;
                    case 'pmc':
                        conn.sendMessage(from, { text: "⚠️ *AVISO:* É proibido invadir PV. Reporte ao ADM para banimento imediato!" })
                        break;
                    case 'agp': // Abrir Grupo
                        if (!isAdmin) return
                        await conn.groupSettingUpdate(from, 'not_announcement')
                        conn.sendMessage(from, { text: "🔓 Grupo Aberto!" })
                        break;
                    case 'fgp': // Fechar Grupo
                        if (!isAdmin) return
                        await conn.groupSettingUpdate(from, 'announcement')
                        conn.sendMessage(from, { text: "🔒 Grupo Fechado! Apenas ADMs falam." })
                        break;
                }
            }
        } catch (e) { console.log("Erro: ", e) }
    })
}

startLeviata()
const http = require('http');
const port = process.env.PORT || 3000;
http.createServer((req, res) => {
  res.write("Leviatã está vivo!");
  res.end();
}).listen(port);
