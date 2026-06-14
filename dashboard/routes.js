const express = require('express');
const router = express.Router();
const passport = require('passport');
const economyManager = require('../config/economyManager');
const warningsManager = require('../config/warningsManager');
const configManager = require('../config/configManager');
const fs = require('fs');
const path = require('path');

// Файлы для YouTube и магазина
const YOUTUBE_FILE = path.join(__dirname, '..', 'data', 'youtube.json');
const SHOP_FILE = path.join(__dirname, '..', 'data', 'shop.json');
const LOGS_FILE = path.join(__dirname, '..', 'data', 'logs.json');

// ============= Middleware =============
function isAuthenticated(req, res, next) {
    if (req.isAuthenticated()) return next();
    res.redirect('/');
}

function isAdmin(req, res, next) {
    // Проверка на админа (можно настроить конкретные ID)
    const adminIds = ['ваш_discord_id']; // Добавьте свой ID
    if (adminIds.includes(req.user.id)) return next();
    res.status(403).send('Доступ запрещён');
}

// ============= Загрузка данных =============
function loadYouTube() {
    if (!fs.existsSync(YOUTUBE_FILE)) {
        fs.writeFileSync(YOUTUBE_FILE, JSON.stringify({ channels: [] }));
        return { channels: [] };
    }
    return JSON.parse(fs.readFileSync(YOUTUBE_FILE, 'utf8'));
}

function saveYouTube(data) {
    fs.writeFileSync(YOUTUBE_FILE, JSON.stringify(data, null, 2));
}

function loadShop() {
    if (!fs.existsSync(SHOP_FILE)) {
        const defaultShop = {
            items: [
                { id: 1, name: '🎣 Удочка', price: 500, description: 'Позволяет ловить рыбу', emoji: '🎣' },
                { id: 2, name: '⛏️ Кирка', price: 800, description: 'Добыча руды', emoji: '⛏️' },
                { id: 3, name: '🐉 Питомец', price: 2000, description: 'Верный спутник', emoji: '🐉' }
            ]
        };
        fs.writeFileSync(SHOP_FILE, JSON.stringify(defaultShop, null, 2));
        return defaultShop;
    }
    return JSON.parse(fs.readFileSync(SHOP_FILE, 'utf8'));
}

function saveShop(data) {
    fs.writeFileSync(SHOP_FILE, JSON.stringify(data, null, 2));
}

function loadLogs() {
    if (!fs.existsSync(LOGS_FILE)) {
        fs.writeFileSync(LOGS_FILE, JSON.stringify([]));
        return [];
    }
    return JSON.parse(fs.readFileSync(LOGS_FILE, 'utf8'));
}

function addLog(action, userId, moderatorId, details) {
    const logs = loadLogs();
    logs.unshift({
        id: Date.now(),
        action,
        userId,
        moderatorId,
        details,
        timestamp: new Date().toISOString()
    });
    // Оставляем только последние 100 записей
    if (logs.length > 100) logs.pop();
    fs.writeFileSync(LOGS_FILE, JSON.stringify(logs, null, 2));
}

// ============= Страницы =============
router.get('/', (req, res) => {
    res.render('index', { user: req.user });
});

router.get('/auth/discord', passport.authenticate('discord'));
router.get('/auth/discord/callback',
    passport.authenticate('discord', { failureRedirect: '/' }),
    (req, res) => {
        addLog('Вход в панель', req.user.id, req.user.id, `Авторизовался через Discord`);
        res.redirect('/dashboard');
    }
);

router.get('/logout', (req, res) => {
    req.logout(() => res.redirect('/'));
});

// ============= Главная панель =============
router.get('/dashboard', isAuthenticated, (req, res) => {
    const config = configManager.getConfig();
    const users = economyManager.getAllUsers();
    const warnings = warningsManager.getAllWarnings();
    const youtube = loadYouTube();
    const shop = loadShop();
    
    const totalMoney = users.reduce((sum, u) => sum + (u.balance || 0), 0);
    const totalWarns = Object.values(warnings.guilds || {}).reduce((sum, guild) => {
        return sum + Object.values(guild.users || {}).reduce((s, warns) => s + warns.length, 0);
    }, 0);
    
    res.render('dashboard', {
        user: req.user,
        config,
        stats: {
            totalUsers: users.length,
            totalMoney,
            totalWarns,
            trackedChannels: youtube.channels.length,
            shopItems: shop.items.length
        }
    });
});

// ============= Пользователи =============
router.get('/users', isAuthenticated, (req, res) => {
    const users = economyManager.getAllUsers();
    res.render('users', { user: req.user, users });
});

router.post('/api/economy/add', isAuthenticated, (req, res) => {
    const { userId, amount } = req.body;
    if (!userId || !amount) return res.status(400).json({ error: 'Укажите userId и amount' });
    
    const amountNum = parseInt(amount);
    economyManager.addBalance(userId, amountNum);
    addLog('Выдача монет', userId, req.user.id, `Выдано ${amountNum} монет`);
    
    res.json({ success: true, newBalance: economyManager.getUserBalance(userId) });
});

router.post('/api/economy/remove', isAuthenticated, (req, res) => {
    const { userId, amount } = req.body;
    if (!userId || !amount) return res.status(400).json({ error: 'Укажите userId и amount' });
    
    const amountNum = parseInt(amount);
    economyManager.addBalance(userId, -amountNum);
    addLog('Забирание монет', userId, req.user.id, `Забрано ${amountNum} монет`);
    
    res.json({ success: true, newBalance: economyManager.getUserBalance(userId) });
});

// ============= Варны =============
router.get('/warnings', isAuthenticated, (req, res) => {
    const warnings = warningsManager.getAllWarnings();
    res.render('warnings', { user: req.user, warnings });
});

router.post('/api/warnings/clear', isAuthenticated, (req, res) => {
    const { userId, guildId } = req.body;
    if (!userId) return res.status(400).json({ error: 'Укажите userId' });
    
    warningsManager.clearWarnings(guildId || 'default', userId);
    addLog('Очистка варнов', userId, req.user.id, `Очищены все предупреждения`);
    
    res.json({ success: true });
});

// ============= Магазин (админка) =============
router.get('/shop-admin', isAuthenticated, (req, res) => {
    const shop = loadShop();
    res.render('shop-admin', { user: req.user, items: shop.items });
});

router.post('/api/shop/add', isAuthenticated, (req, res) => {
    const { name, price, description, emoji } = req.body;
    if (!name || !price) return res.status(400).json({ error: 'Укажите название и цену' });
    
    const shop = loadShop();
    const newId = Math.max(...shop.items.map(i => i.id), 0) + 1;
    shop.items.push({
        id: newId,
        name,
        price: parseInt(price),
        description: description || 'Нет описания',
        emoji: emoji || '🎁'
    });
    saveShop(shop);
    addLog('Добавление товара', req.user.id, req.user.id, `Добавлен товар: ${name} (${price} монет)`);
    
    res.redirect('/shop-admin');
});

router.post('/api/shop/remove', isAuthenticated, (req, res) => {
    const { itemId } = req.body;
    const shop = loadShop();
    const item = shop.items.find(i => i.id == itemId);
    shop.items = shop.items.filter(i => i.id != itemId);
    saveShop(shop);
    addLog('Удаление товара', req.user.id, req.user.id, `Удалён товар: ${item?.name || itemId}`);
    
    res.redirect('/shop-admin');
});

// ============= YouTube управление =============
router.get('/youtube', isAuthenticated, (req, res) => {
    const youtube = loadYouTube();
    res.render('youtube', { user: req.user, channels: youtube.channels });
});

router.post('/api/youtube/add', isAuthenticated, (req, res) => {
    const { channelId, channelName, discordChannelId } = req.body;
    if (!channelId || !channelName) return res.status(400).json({ error: 'Укажите ID канала и название' });
    
    const youtube = loadYouTube();
    if (youtube.channels.find(c => c.channelId === channelId)) {
        return res.status(400).json({ error: 'Канал уже отслеживается' });
    }
    
    youtube.channels.push({
        channelId,
        channelName,
        discordChannelId: discordChannelId || null,
        lastVideoId: null,
        lastCheck: null
    });
    saveYouTube(youtube);
    addLog('Добавление YouTube', req.user.id, req.user.id, `Добавлен канал: ${channelName} (${channelId})`);
    
    res.redirect('/youtube');
});

router.post('/api/youtube/remove', isAuthenticated, (req, res) => {
    const { channelId } = req.body;
    const youtube = loadYouTube();
    const channel = youtube.channels.find(c => c.channelId === channelId);
    youtube.channels = youtube.channels.filter(c => c.channelId !== channelId);
    saveYouTube(youtube);
    addLog('Удаление YouTube', req.user.id, req.user.id, `Удалён канал: ${channel?.channelName || channelId}`);
    
    res.redirect('/youtube');
});

// ============= Топ пользователей =============
router.get('/leaderboard', isAuthenticated, (req, res) => {
    const users = economyManager.getAllUsers();
    const sorted = users.sort((a, b) => (b.balance || 0) - (a.balance || 0)).slice(0, 20);
    res.render('leaderboard', { user: req.user, users: sorted });
});

// ============= Логи действий =============
router.get('/logs', isAuthenticated, (req, res) => {
    const logs = loadLogs();
    res.render('logs', { user: req.user, logs });
});

// ============= Настройки =============
router.post('/api/config', isAuthenticated, (req, res) => {
    const { prefix, welcomeMessage, autoRoleId, dailyAmount, workMin, workMax } = req.body;
    
    const updates = {};
    if (prefix) updates.prefix = prefix;
    if (welcomeMessage) updates.welcomeMessage = welcomeMessage;
    if (autoRoleId) updates.autoRoleId = autoRoleId;
    if (dailyAmount || workMin || workMax) {
        updates.economy = {};
        if (dailyAmount) updates.economy.dailyAmount = parseInt(dailyAmount);
        if (workMin) updates.economy.workMin = parseInt(workMin);
        if (workMax) updates.economy.workMax = parseInt(workMax);
    }
    
    configManager.updateConfig(updates);
    addLog('Изменение настроек', req.user.id, req.user.id, 'Обновлена конфигурация бота');
    
    res.redirect('/dashboard');
});

module.exports = router;