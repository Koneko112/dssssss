const express = require('express');
const session = require('express-session'); 
require('dotenv').config();
const { Client, GatewayIntentBits, Collection } = require('discord.js');
const passport = require('passport');
const DiscordStrategy = require('passport-discord').Strategy;
const path = require('path');
const fs = require('fs');

// ====== ИНИЦИАЛИЗАЦИЯ БОТА ======
const client = new Client({
    intents: [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildMessages,
        GatewayIntentBits.MessageContent,
        GatewayIntentBits.GuildMembers
    ]
});

client.commands = new Collection();

// ====== ЗАГРУЗКА КОМАНД ======
const commandFiles = fs.readdirSync('./commands').filter(file => file.endsWith('.js'));
for (const file of commandFiles) {
    const command = require(`./commands/${file}`);
    client.commands.set(command.name, command);
}

// ====== ЗАГРУЗКА СОБЫТИЙ ======
const eventFiles = fs.readdirSync('./events').filter(file => file.endsWith('.js'));
for (const file of eventFiles) {
    const event = require(`./events/${file}`);
    if (event.once) {
        client.once(event.name, (...args) => event.execute(...args, client));
    } else {
        client.on(event.name, (...args) => event.execute(...args, client));
    }
}

// ====== ВЕБ-СЕРВЕР ======
const app = express();
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'dashboard', 'views'));
app.use(express.static(path.join(__dirname, 'public')));
app.use(express.urlencoded({ extended: true }));
app.use(express.json());

// ====== СЕССИЯ ======
app.use(session({
    secret: process.env.SESSION_SECRET,
    resave: false,
    saveUninitialized: false
}));

// ====== PASSPORT ======
app.use(passport.initialize());
app.use(passport.session());

passport.serializeUser((user, done) => done(null, user));
passport.deserializeUser((obj, done) => done(null, obj));

passport.use(new DiscordStrategy({
    clientID: process.env.CLIENT_ID,
    clientSecret: process.env.CLIENT_SECRET,
    callbackURL: process.env.CALLBACK_URL,
    scope: ['identify', 'guilds']
}, (accessToken, refreshToken, profile, done) => {
    process.nextTick(() => done(null, profile));
}));

// ====== МАРШРУТЫ ======
const routes = require('./dashboard/routes');
app.use('/', routes);

// ====== ЗАПУСК ======
const PORT = process.env.PORT || 3000;

client.login(process.env.TOKEN);

client.once('ready', () => {
    console.log(`✅ Бот запущен как ${client.user.tag}`);
    console.log(`📊 Серверов: ${client.guilds.cache.size}`);
    setInterval(() => {
    checkYouTubeRSS(client);
}, 300000); // 5 минут
    const { checkYouTubeRSS } = require('./utils/youtubeRSS');
    app.listen(PORT, () => {
        console.log(`🌐 Панель запущена → http://localhost:${PORT}`);
    });
});