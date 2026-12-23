// Text and per-game details. Edit wording here; app.js holds the code.
// In a game's rules, put ||double bars|| around a spoiler to hide it until it's clicked.
window.CONTENT = {
  intro: 'Six games, one year, and a cash prize! Pick a game, get through it as fast as you can, and submit your time. Your best run in each game earns points by leaderboard position. Your five best games count toward your total, and the most points when the season closes wins. Run each one as many times as you like and improve your times for a shot at the inaugural SpeedLeague title!',
  timing: {
    real_time: 'Real time',
    load_removed: 'Real time without loads (LiveSplit “Game Time”)',
    in_game: 'In-game timer (LiveSplit “Game Time”)'
  },
  games: {
    'celeste': {
      color: '#ff7d98',
      get: 'Buy it on Steam, Epic or itch.io and play on PC.',
      rules: ['Start on a fresh save file. Finish by completing Chapter 7, The Summit.', 'No Assist Mode or Variants.', 'The in-game timer is the official time.'],
      setup: 'In LiveSplit, enter “Celeste” as the game name, click Activate, then compare against Game Time.'
    },
    'portal': {
      color: '#5aaeff',
      get: 'Buy Portal (the first game) on Steam.',
      rules: ['Start a new game from Chapter 1. Finish by defeating ||GLaDOS||.', 'No console commands or cheats.', 'Load-removed time is the official time.'],
      setup: 'In LiveSplit, enter “Portal” as the game name, click Activate, then compare against Game Time.'
    },
    'ghostrunner': {
      color: '#3be8d0',
      get: 'Buy the first Ghostrunner, not Ghostrunner 2, on Steam, Epic or GOG.',
      rules: ['Any% Inbounds: start a new game and finish all 17 levels in order.', 'Follow the “Any% Inbounds” rules on speedrun.com for what counts as in bounds.', 'No Assist Mode.', 'Load-removed time is the official time.'],
      setup: 'In LiveSplit, enter “Ghostrunner” as the game name, click Activate, then compare against Game Time. If there is no Activate button, get the load remover from the resources on Ghostrunner’s speedrun.com page.'
    },
    'cuphead': {
      color: '#ff9350',
      get: 'Buy it on Steam. The DLC isn’t needed.',
      rules: ['Start on an empty save slot. Finish by beating ||the Devil||.', 'Fight Every Boss on Regular', 'Don’t use anything from the DLC.', 'Load-removed time is the official time.'],
      setup: 'In LiveSplit, enter “Cuphead” as the game name, click Activate, then compare against Game Time.'
    },
    'smb3': {
      color: '#f7d14a',
      get: 'Refer to Discord for emulator setup instructions.',
      rules: ['Start from the title screen. Finish by beating ||Bowser|| and reaching the end.', 'Warp whistles are allowed.', 'No save states, rewind, fast-forward or cheats.', 'Real time is the official time.'],
      setup: 'Start and split by hand in LiveSplit, compared against Real Time.'
    },
    'punch-out': {
      color: '#8fdc6a',
      get: 'Refer to Discord for emulator setup instructions.',
      rules: ['Start a new game at Glass Joe. Finish by beating ||Super Macho Man||.', 'No passwords.', 'No save states, rewind, fast-forward or cheats.', 'Real time is the official time.'],
      setup: 'Start and split by hand in LiveSplit, compared against Real Time.'
    }
  },
  glitches: ['Play every level in order. Stay inside the playable area, and don’t pass through walls or locked doors.', 'Fast movement, big jumps and skipping optional fights are fine, and so are SMB3’s warps.', 'Bret decides anything unclear. Ask before you build a run around it.'],
  pausing: ['You may pause mid-run only if you promise not to plan routes, practice on another save, rewind or anything similar. This is for real life, like starting a run at 10pm and needing to sleep before work. It isn’t for looking up where to go.', 'Pause only after completing a level or boss, preferably on a menu screen.', 'Note any breaks when you submit the run.']
};
