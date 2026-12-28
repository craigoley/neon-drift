# Neon Drift roadmap

A goal under **Decided** comes from a ruling or from this repository's own documents. Goals are in order. A goal added
later under **Proposed** comes after them, and the owner may strike it. Check what is already live before you plan,
because this page says where the product is going and not what is built. Each task should change something a player can
see, do or rely on.

**How far to go:** on 2026-12-24 the owner asked for better graphics, look, feel, interface and gameplay, and left the
choices to whoever plans and builds. So a better-looking or more enjoyable round is reason enough for a task. Judge
from the round as a player sees it: is it clear what to do, does it look good, is it fun, where would I stop? A play
report, where there is one, has pictures of it. Plan one or two tasks at a time, the ones a player gains most from,
and leave a goal alone once it is reached. If every goal here is reached, plan nothing.

**Who it is for:** someone with a phone and two minutes who wants one more run.

## Decided

1. **It plays on a phone as well as on a keyboard.** Every control has a touch path, every hint names the control that the
   player really has, and the frame rate holds on a mid-range phone.
2. **It always opens and always says what is wrong.** A device that cannot run the game, or a mode that cannot connect,
   gets a plain sentence and a way back. It never gets a blank screen.
3. **Every mode on the start screen works.** Classic, Daily, VS Computer, 2P Race and Zen each start, end and return to
   the menu.
4. **The same seed gives the same run.** The daily course, the rival ghost and the two-player race depend on it. A change
   to the simulation in `src/game/` must keep recorded runs valid or say plainly why it cannot.

5. **Comfortable to look at.** Players who ask their device for less motion get less camera shake and flashing. Built in
   December 2026; a new effect must follow the same setting.
6. **A clear next goal.** The screen after a run shows the one mission or rank the player is closest to and how much is
   left. Today that is only on the missions page.
7. **Another race is one tap away.** After a race against the computer, the player can race again without the menu. Built
   in December 2026.
8. **Every moment feels like something.** A close pass, a pickup, a milestone, a new best and a wipeout each have their own
   look and sound, and a rare one feels bigger than a common one. No message covers the car or the traffic ahead, and
   distances use one unit everywhere. Players who asked for less motion or no sound still see everything that happened.
9. **Every world is a place.** A player can tell each world from a picture without its colors: its own roadside shapes and
   horizon. Entering one names it, where the game now says only "NEW BIOME".
10. **A run that tells a story.** The road asks for something different as a run goes on, such as a dense stretch, a calm one
    or a gap to thread, and the player can see it coming. The daily course stays the same for everyone.

The road, the ground grid, the palms, the soundtrack and, in the race, the picture that gets less sharp on a weak phone were
redone in December 2026; do not redo those.

## Proposed

11. **Good news reads as good news.** A goal met during a run says so. Today finishing "Collect 3 powerups" shows just those words in
    large letters, which reads as an order. The others already say it: a new best, a new world and a finished mission.
12. **No message lies over another.** The line for a close pass is drawn across the powerups that the player holds. The same line shows
    `CLEAN xN` and `MISS · 1 LEFT` in the daily.
13. **Zen holds its frame rate on a weak phone.** The race draws fewer pixels when a phone can't keep up. Zen never measures its own
    frames, and keeps whatever the last race left. It should start sharp and adapt by itself, with the same switch to turn that off.
    The thin lines of the ground must not start to flicker.

## Always true

- `src/game/` never imports three, tuning values live in `src/utils/constants.ts`, and shapes and sounds are made in code.
- Orange and red mean danger, and cyan is the player's car. Scenery stays quieter than both.
- The car has no headlight beams on the road. They were tried twice and looked wrong.
- What a player did is saved on the device only.

## Not now

- Accounts, names, chat, an online leaderboard or racing against strangers. The game keeps player data on the device.
- Ads, purchases with real money, or any paid service.
- A change to scoring, to what credits buy or to saved progress. Those stay with the owner.
- A change to how the car handles. The owner judges that on a phone.

## For whoever builds a task

- Put each new test in one of the existing test folders: `src/game/__tests__/`, `src/net/__tests__/`,
  `src/rendering/__tests__/`, `src/state/__tests__/`, `src/ui/__tests__/`, `src/utils/__tests__/` or
  `src/zen/__tests__/`. The fleet's review looks for tests only there.
- Unit tests cannot see the canvas. Put the rule in a pure function and test that. The browser check covers drawing.
- For each text or effect that you put on the screen, say in the task when it leaves again, and test that it does. A hint in Zen once stayed for
  good, and every check passed, because all of them asked if it could be read and none asked if it went away.
- The fleet cannot push `.github/workflows/` files. A person or a Claude Code session opens those pull requests.
