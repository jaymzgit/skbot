require('dotenv').config();
const fs = require('fs');
const TelegramBot = require('node-telegram-bot-api');
const express = require('express');
const natural = require('natural');
const compromise = require('compromise');

// ─── CONFIG ────────────────────────────────────────────────────────────────────
const token = process.env.TELEGRAM_TOKEN;
const bot = new TelegramBot(token, { polling: true });
const app = express();
const port = process.env.PORT || 3000;

// NLP Tools
const tokenizer = new natural.WordTokenizer();
const stemmer = natural.PorterStemmer;
const { JaroWinklerDistance } = natural;

// ─── FILE HELPERS ──────────────────────────────────────────────────────────────
/*Reads blacklist.txt and returns an array of trimmed, lowercase words.*/
function readBlacklist() {
  try {
    return fs
      .readFileSync('blacklist.txt', 'utf8')
      .replace(/\r\n/g, '\n')
      .split('\n')
      .map(w => w.trim().toLowerCase())
      .filter(Boolean);
  } catch {
    return [];
  }
}

/*Appends a timestamped entry to logs.txt.*/
function writeLog(entry) {
  const timestamp = getTimestamp();
  fs.appendFile('logs.txt', `\r\n[${timestamp}]\n${entry}\n`, err => {
    if (err) console.error('Log write error:', err);
  });
}

function getTimestamp() {
  const d = new Date();
  const pad = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

/**
 * Pre-processes text:
 *  1. Lowercase
 *  2. Strip leet-speak substitutions (3→e, 4→a, 0→o, 1→i, @→a, $→s, etc.)
 *  3. Remove punctuation/extra spaces
 */
function normalizeText(text) {
  return text
    .toLowerCase()
    .replace(/3/g, 'e')
    .replace(/4/g, 'a')
    .replace(/0/g, 'o')
    .replace(/1/g, 'i')
    .replace(/@/g, 'a')
    .replace(/\$/g, 's')
    .replace(/5/g, 's')
    .replace(/7/g, 't')
    .replace(/[^a-z\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Stem a word using Porter Stemmer so variations
 * ("running", "runs", "ran") all map to the same root.
 */
function stemWord(word) {
  return stemmer.stem(word);
}

/**
 * Build a stemmed set from the blacklist for fast lookup.
 */
function buildStemmedBlacklist(blacklist) {
  return blacklist.map(word => ({
    original: word,
    stemmed: stemWord(word),
  }));
}

/**
 * Detects obfuscation: repeated characters ("heeello" → "hello"),
 * spaced-out letters ("h e l l o" → "hello"), and zero-width chars.
 */
function deobfuscate(text) {
  return text
    // Remove zero-width / invisible Unicode characters
    .replace(/[\u200B-\u200D\uFEFF\u00AD]/g, '')
    // Collapse spaced-out letters: "h e l l o" → "hello"
    .replace(/\b([a-z])\s(?=[a-z]\b)/gi, '$1')
    // Collapse excessive repeated chars: "heeello" → "hello"
    .replace(/(.)\1{2,}/g, '$1');
}

/**
 * Uses compromise NLP to lemmatize tokens (reduces "better" → "good", etc.)
 * and returns an array of base forms.
 */
function lemmatizeTokens(tokens) {
  return tokens.map(token => {
    const doc = compromise(token);
    const verbs = doc.verbs().toInfinitive().out('array');
    const nouns = doc.nouns().toSingular().out('array');
    return verbs[0] || nouns[0] || token;
  });
}

/**
 * Core NLP scan: returns the matched rule or null.
 *
 * Strategy (layered):
 *  1. Exact / substring match on normalized text
 *  2. Stemmed token match
 *  3. Lemmatized token match
 *  4. Fuzzy match (Jaro-Winkler ≥ 0.92) for typo resilience
 */
function scanMessage(rawText, blacklist) {
  if (!rawText || typeof rawText !== 'string') return null;

  // --- Pre-process ---
  const deobfuscated = deobfuscate(rawText);
  const normalized = normalizeText(deobfuscated);
  const tokens = tokenizer.tokenize(normalized);
  const stemmedBlacklist = buildStemmedBlacklist(blacklist);

  for (const entry of stemmedBlacklist) {
    const { original, stemmed: stemmedBL } = entry;

    // 1. Exact substring match (catches phrases too)
    if (normalized.includes(original)) {
      return { word: original, method: 'exact' };
    }

    // 2. Stemmed token match
    for (const token of tokens) {
      if (stemWord(token) === stemmedBL) {
        return { word: original, method: 'stem', matched: token };
      }
    }

    // 3. Lemmatized token match
    const lemmas = lemmatizeTokens(tokens);
    for (const lemma of lemmas) {
      if (lemma === original || stemWord(lemma) === stemmedBL) {
        return { word: original, method: 'lemma', matched: lemma };
      }
    }

    // 4. Fuzzy match per token (Jaro-Winkler)
    for (const token of tokens) {
      if (token.length < 3) continue; // skip tiny words
      const similarity = JaroWinklerDistance(token, original, { ignoreCase: true });
      if (similarity >= 0.92) {
        return { word: original, method: 'fuzzy', matched: token, score: similarity.toFixed(3) };
      }
    }
  }

  return null; // clean message
}

// ─── ADMIN CHECK HELPER ────────────────────────────────────────────────────────

async function isAdmin(chatId, userId) {
  try {
    const member = await bot.getChatMember(chatId, userId);
    return member.status === 'administrator' || member.status === 'creator';
  } catch {
    return false;
  }
}

// ─── BOT COMMANDS ──────────────────────────────────────────────────────────────

// /add <word> — admin only
bot.onText(/\/add (.+)/, async (msg, match) => {
  const chatId = msg.chat.id;
  const messageId = msg.message_id;
  const newWord = match[1].trim().toLowerCase();

  bot.deleteMessage(chatId, messageId).catch(() => {});

  if (!(await isAdmin(chatId, msg.from.id))) {
    return bot.sendMessage(chatId, '⛔ You do not have permission to do that!');
  }

  const existing = readBlacklist();
  if (existing.includes(newWord)) {
    return bot.sendMessage(chatId, `ℹ️ "${newWord}" is already in the blacklist.`);
  }

  fs.appendFile('blacklist.txt', `\r\n${newWord}`, err => {
    if (err) return bot.sendMessage(chatId, '❌ Failed to update blacklist.');
    bot.sendMessage(chatId, `✅ Added "${newWord}" to the blacklist.`);
  });
});

// /remove <word> — admin only
bot.onText(/\/remove (.+)/, async (msg, match) => {
  const chatId = msg.chat.id;
  const messageId = msg.message_id;
  const targetWord = match[1].trim().toLowerCase();

  bot.deleteMessage(chatId, messageId).catch(() => {});

  if (!(await isAdmin(chatId, msg.from.id))) {
    return bot.sendMessage(chatId, '⛔ You do not have permission to do that!');
  }

  let words = readBlacklist();
  if (!words.includes(targetWord)) {
    return bot.sendMessage(chatId, `ℹ️ "${targetWord}" is not in the blacklist.`);
  }

  words = words.filter(w => w !== targetWord);
  fs.writeFile('blacklist.txt', words.join('\n'), err => {
    if (err) return bot.sendMessage(chatId, '❌ Failed to update blacklist.');
    bot.sendMessage(chatId, `✅ Removed "${targetWord}" from the blacklist.`);
  });
});

// /list — admin only, shows current blacklist
bot.onText(/\/list/, async (msg) => {
  const chatId = msg.chat.id;
  const messageId = msg.message_id;

  bot.deleteMessage(chatId, messageId).catch(() => {});

  if (!(await isAdmin(chatId, msg.from.id))) {
    return bot.sendMessage(chatId, '⛔ You do not have permission to do that!');
  }

  const words = readBlacklist();
  if (!words.length) return bot.sendMessage(chatId, 'ℹ️ Blacklist is empty.');
  bot.sendMessage(chatId, `📋 Blacklist (${words.length} words):\n${words.map(w => `• ${w}`).join('\n')}`);
});

// ─── MESSAGE HANDLER ───────────────────────────────────────────────────────────

bot.on('message', async (msg) => {
  // Only process text messages
  if (!msg.text) return;

  const chatId = msg.chat.id;
  const messageId = msg.message_id;
  const blacklist = readBlacklist();

  if (!blacklist.length) return;

  const match = scanMessage(msg.text, blacklist);

  if (match) {
    const timestamp = getTimestamp();
    const logEntry = `User: ${msg.from?.username || msg.from?.id}\nMethod: ${match.method}\nTrigger: "${match.word}"${match.matched ? ` (matched: "${match.matched}")` : ''}${match.score ? ` [score: ${match.score}]` : ''}\nText: ${msg.text}`;

    console.log(`[${timestamp}] Removed message — trigger: "${match.word}" via ${match.method}`);
    writeLog(logEntry);

    bot.deleteMessage(chatId, messageId).catch(() => {});
  }
});

// ─── WEB SERVER ────────────────────────────────────────────────────────────────

app.get('/', (req, res) => res.send('🤖 SK Bot is online'));
app.listen(port, () => console.log(`Server running at http://localhost:${port}`));
