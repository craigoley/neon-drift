# Neon Drift roadmap

A goal under **Decided** comes from a ruling or from this repository's own documents. A goal under **Proposed** is a
suggestion: it comes after every decided goal and the owner may strike it. Goals are in order. Check what is already live
before you plan, because this page says where the product is going and not what is built. Each task should change something
a player can see, do or rely on. If nothing here is worth building next, plan nothing.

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

Always: `src/game/` never imports three, tuning values live in `src/utils/constants.ts`, and shapes and sounds are made in
code.

## Proposed

5. **Comfortable to look at.** Players who ask their device for less motion get less camera shake and flashing.
6. **A clear next goal.** After a run, the player can see the mission or rank they are closest to.
7. **Another race is one tap away.** After a race against the computer, the player can race again without the menu.

## Not now

- Accounts, names, chat, an online leaderboard or racing against strangers. The game keeps player data on the device.
- Ads, purchases with real money, or any paid service.
- A change to handling, difficulty, scoring or saved progress. How the game feels is judged by the owner on a phone.

## For whoever builds a task

- Put each new test in one of the existing test folders: `src/game/__tests__/`, `src/net/__tests__/`,
  `src/rendering/__tests__/`, `src/state/__tests__/`, `src/ui/__tests__/`, `src/utils/__tests__/` or
  `src/zen/__tests__/`. The fleet's review looks for tests only there.
- Unit tests cannot see the canvas. Put the rule in a pure function and test that. The browser check covers drawing.
- The fleet cannot push `.github/workflows/` files. A person or a Claude Code session opens those pull requests.
