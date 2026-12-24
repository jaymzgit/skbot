<h1 align="center">SK Bot</h1>

<p align="center">
  <b>Keeps spam out of the group chat.</b><br />
  A Telegram moderation bot for the Sains Komputer SPM group.
</p>

<p align="center">
  <img alt="Node.js: bot" src="https://img.shields.io/badge/Node.js-bot-5fa04e?style=flat-square&logo=nodedotjs&logoColor=white" />
  <img alt="Telegram: Bot API" src="https://img.shields.io/badge/Telegram-Bot%20API-26a5e4?style=flat-square&logo=telegram&logoColor=white" />
</p>

<p align="center">
  <a href="#features">Features</a> ·
  <a href="#how-it-works">How it works</a> ·
  <a href="#getting-started">Getting started</a> ·
  <a href="#credits">Credits</a>
</p>

SK Bot reads each text message in the group and deletes the ones that match a blacklist, even when the sender tries to disguise the word. It was made for the [Sains Komputer SPM Telegram group](https://t.me/SainsKomputerSPM2021).

## Features

|  | Feature |  |
| :--: | :-- | :-- |
| 🧹 | **Auto-delete** | Removes messages that contain a blacklisted word or phrase. |
| 🕵️ | **Sees through tricks** | Handles `h e l l o`, `heeello`, `h3ll0`, invisible characters and small typos. |
| 📝 | **Logs** | Saves every removal to `logs.txt` with the user, the trigger and how it matched. |
| 🛡️ | **Admin commands** | Only group admins can change the blacklist. |

| Command | What it does |
| :-- | :-- |
| `/add <word>` | Add a word to the blacklist |
| `/remove <word>` | Remove a word |
| `/list` | Show the blacklist |

## How it works

Each message is cleaned up first, then checked in this order until something matches:

1. **Exact:** the blacklisted text appears in the message
2. **Stem:** the words share a root, such as "running" and "runs"
3. **Base form:** the verb or singular noun matches
4. **Fuzzy:** the words are at least 92% similar (Jaro-Winkler)

**Built with** Node.js, node-telegram-bot-api, natural, compromise and Express.

## Getting started

Create a bot with [@BotFather](https://t.me/BotFather) and copy its token. For a group, turn off the bot's privacy mode and make it an admin that can delete messages.

```bash
git clone https://github.com/jaymzgit/skbot.git
cd skbot
npm install dotenv node-telegram-bot-api@0.66 express natural compromise
echo "TELEGRAM_TOKEN=your-token" > .env
node index.js
```

The blacklist is saved in `blacklist.txt`, one word per line. The bot does nothing until it has at least one word.

## Credits

Built by [jaymzgit](https://github.com/jaymzgit) and [SottaByte98](https://github.com/SottaByte98).

## License

Copyright © 2021–2026 JaymzGit. Please do not copy or distribute this code without my permission.
