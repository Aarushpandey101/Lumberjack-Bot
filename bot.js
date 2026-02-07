const mineflayer = require('mineflayer')
const { pathfinder, Movements, goals } = require('mineflayer-pathfinder')
const collectBlock = require('mineflayer-collectblock').plugin
const pvp = require('mineflayer-pvp').plugin
const autoEat = require('mineflayer-auto-eat').plugin
const toolPlugin = require('mineflayer-tool').plugin
const Vec3 = require('vec3')
const express = require('express') // <--- NEW: Import Express

// --- 1. SETTINGS (EDIT THESE) ---
const SERVER_IP = 'THE_HOME_BASE.aternos.me'
const SERVER_PORT = 46743
const BOT_NAME = 'LumberBot'
const OWNER = 'Aarushpandey111' 
const AUTHME_PASSWORD = 'Lumberjack11' 

// --- 2. CHEST SETTINGS ---
const CHEST_POS = new Vec3(100, 64, 100) 

// --- 3. ITEMS TO TAKE ---
const ITEMS_TO_TAKE = [
    { name: 'iron_axe', count: 1 },
    { name: 'iron_pickaxe', count: 1 },
    { name: 'cooked_beef', count: 32 }
]

// --- 4. RENDER WEB SERVER (KEEPS BOT ALIVE) ---
const app = express()
const port = process.env.PORT || 3000

app.get('/', (req, res) => {
  res.send('Bot is running!')
})

app.listen(port, () => {
  console.log(`Web server listening on port ${port}`)
})
// ----------------------------------------------

const bot = mineflayer.createBot({
  host: SERVER_IP,
  port: SERVER_PORT,
  username: BOT_NAME,
  version: false
})

bot.loadPlugin(pathfinder)
bot.loadPlugin(collectBlock)
bot.loadPlugin(pvp)
bot.loadPlugin(autoEat)
bot.loadPlugin(toolPlugin)

let isWorking = false
let isSleeping = false

// --- EVENTS ---

bot.on('spawn', () => {
  console.log(`${BOT_NAME} is online.`)
  setTimeout(() => bot.chat(`/login ${AUTHME_PASSWORD}`), 2000)
  
  const defaultMove = new Movements(bot)
  defaultMove.canDig = false 
  bot.pathfinder.setMovements(defaultMove)
  
  bot.autoEat.options.priority = 'foodPoints'
  bot.autoEat.options.startAt = 14
})

bot.on('respawn', async () => {
    bot.chat('I died! Going back to chest...')
    await goResupply()
})

bot.on('time', () => {
  if (!bot.time.timeOfDay) return;
  if (bot.time.timeOfDay > 12542 && bot.time.timeOfDay < 23458 && !isSleeping) {
    goToSleep();
  }
})

bot.on('wake', () => {
  isSleeping = false
  bot.chat('Good morning! Back to work.')
  if (isWorking) findAndChop()
})

bot.on('physicTick', () => {
  if (!bot.pvp.target) {
    const entity = bot.nearestEntity(e => e.type === 'mob' && e.position.distanceTo(bot.entity.position) < 3 && e.mobType !== 'Armor Stand')
    if (entity) {
      bot.pvp.attack(entity)
    }
  }
})

bot.on('chat', async (username, message) => {
  if (username !== OWNER) return 

  if (message.includes('to teleport')) { 
      bot.chat('/tpaccept')
      bot.chat('Teleport accepted.')
      return
  }

  const cmd = message.split(' ')[0].toLowerCase()

  if (cmd === 'chop') {
    isWorking = true
    bot.chat('Lumberjack Mode: ON')
    findAndChop()
  }

  if (cmd === 'stop') {
    isWorking = false
    bot.pathfinder.setGoal(null)
    bot.chat('Stopping.')
  }

  if (cmd === 'supply') {
    bot.chat('Manual resupply requested.')
    goResupply()
  }

  if (cmd === 'drop') {
    const p = bot.players[username]
    if (p && p.entity) {
      bot.chat('Dropping wood.')
      await bot.lookAt(p.entity.position)
      for (const item of bot.inventory.items()) {
        if (item.name.includes('log') || item.name.includes('plank') || item.name.includes('stick')) {
          await bot.tossStack(item)
        }
      }
    } else {
        bot.chat('Come closer first.')
    }
  }
  
  if (cmd === 'inv') {
      const items = bot.inventory.items().map(i => i.name).join(', ')
      bot.chat(`I have: ${items}`)
  }
})

// --- LOGIC FUNCTIONS ---

async function goToSleep() {
  const bed = bot.findBlock({ matching: block => bot.isABed(block), maxDistance: 32 })
  if (bed) {
    bot.chat('Sleeping...')
    isSleeping = true
    bot.pathfinder.setGoal(null)
    try {
      await bot.sleep(bed)
    } catch (err) {
      bot.chat(`I can't sleep right now.`)
      isSleeping = false
    }
  }
}

async function goResupply() {
    isWorking = false 
    bot.chat('Heading to chest...')
    try {
        await bot.pathfinder.goto(new goals.GoalBlock(CHEST_POS.x, CHEST_POS.y, CHEST_POS.z))
        
        const chestBlock = bot.blockAt(CHEST_POS)
        if (!chestBlock) { bot.chat('No chest found here!'); return }
        
        const chest = await bot.openChest(chestBlock)
        for (const itemReq of ITEMS_TO_TAKE) {
            const itemID = bot.registry.itemsByName[itemReq.name].id
            if (chest.findContainerItem(itemID)) {
                await chest.withdraw(itemID, null, itemReq.count)
            }
        }
        await chest.close()
        bot.armorManager.equipAll()
        bot.chat('Resupplied.')
    } catch (err) {
        bot.chat(`Resupply failed: ${err.message}`)
    }
}

async function findAndChop() {
  if (!isWorking || isSleeping) return

  const hasAxe = bot.inventory.items().find(item => item.name.includes('_axe'))
  if (!hasAxe) { 
      bot.chat('No axe! Going to supply chest.')
      await goResupply()
      return 
  }

  const woodBlock = bot.findBlock({ matching: (b) => b.name.includes('log') && !b.name.includes('stripped'), maxDistance: 64 })
  if (woodBlock) {
    try {
      await bot.collectBlock.collect(woodBlock)
      findAndChop() 
    } catch (err) { moveRandomly() }
  } else {
    bot.chat('Scouting...')
    moveRandomly()
  }
}

async function moveRandomly() {
  if (!isWorking || isSleeping) return
  const x = bot.entity.position.x + (Math.random() * 40 - 20)
  const z = bot.entity.position.z + (Math.random() * 40 - 20)
  try { await bot.pathfinder.goto(new goals.GoalXZ(x, z)); findAndChop() } catch (e) { findAndChop() }
}

bot.on('error', console.log)
bot.on('kicked', console.log)
