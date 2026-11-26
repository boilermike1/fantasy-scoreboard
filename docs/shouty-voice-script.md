# Shouty voice script

Shouty yells touchdowns, turnovers and big plays on the Live tab (`web/shouty.js`):
"TOUCHDOWN! CINCINNATI BENGALS! JOE BURROW! 41 YARD TOUCHDOWN PASS TO! JA'MARR CHASE!". Each call has two
parts:

- **An opener** ("TOUCHDOWN!", "INTERCEPTION!", "BIG PLAY!"). These are the lines below, along with two
  closers that play only for your own Sleeper team. Each one is shouted by the browser's voice until its
  recording is in `web/shouty/`. Then the recording plays instead.
- **The call itself**: the team, then names and yards. The browser's own voice always says this part,
  since it changes with every play.

Drop the files into `web/shouty/` with the names below and deploy. Nothing else changes, because the
site checks which files exist (`/api/shouty/clips`). Add or reword lines in `web/shouty/clips.json`.
Any line with a missing file falls back to the browser's voice. Several takes of the same line are
fine (the three touchdown files): Shouty never plays the same take twice running.

## Making the clips

Any recording works: your phone, a microphone, or an AI voice tool. With ElevenLabs:

1. Use **Voice Design** to make an original voice, for example: *"A wildly over-excited American
   sports announcer, middle-aged man, raspy, yelling at the top of his lungs, slightly cartoonish."*
   Don't clone a real person's voice.
2. Set stability low (about 30%) and style high (about 70%), so it sounds unhinged rather than
   polished.
3. Generate each line, keep the best take, and export it as MP3. Trim the silence at both ends.
   Shouty plays the clips back to back, so dead air ruins the cadence.

Keep each clip under about 3 seconds. Mono, 44.1 kHz MP3 at 128 kbps is plenty.

## The lines

| File | Line | Plays |
|---|---|---|
| td-1.mp3 | TOUCHDOWN! | opens every touchdown call |
| td-2.mp3 | TOUCHDOWN! | (another take) |
| td-3.mp3 | TOUCHDOWN! | (another take) |
| int-1.mp3 | INTERCEPTION! | opens an interception |
| int-2.mp3 | INTERCEPTION! | (another take) |
| fumble-1.mp3 | FUMBLE! | opens a lost fumble |
| fumble-2.mp3 | LOOSE BALL! | |
| big-1.mp3 | BIG PLAY! | opens a 20+ yard play |
| big-2.mp3 | BIG PLAY! | (another take) |
| yours-1.mp3 | THAT'S YOUR GUY! | after a play that helps your fantasy team |
| yours-2.mp3 | CHA-CHING! | |
| ouch-1.mp3 | OHHH, THAT'S GONNA COST YOU! | when your player throws a pick or fumbles (then a sad trombone) |
| ouch-2.mp3 | BENCH HIM! | |

## What a call sounds like

Every call opens with sound effects (an air horn and crowd for touchdowns, crowd for everything else),
then the opener, the team the play is good news for, and the call:

| Play | Call |
|---|---|
| Passing TD | TOUCHDOWN! · CINCINNATI BENGALS! · JOE BURROW! · 41 YARD TOUCHDOWN PASS TO! · JA'MARR CHASE! |
| Rushing TD | TOUCHDOWN! · BALTIMORE RAVENS! · DERRICK HENRY! · 12 YARD TOUCHDOWN RUN! |
| QB scramble TD | TOUCHDOWN! · PHILADELPHIA EAGLES! · JALEN HURTS! · 8 YARD TOUCHDOWN SCRAMBLE! |
| Pick-six | TOUCHDOWN! · CHICAGO BEARS! · JAYLON JOHNSON! · 67 YARD PICK SIX! · OFF OF! · BAKER MAYFIELD! |
| Return TD | TOUCHDOWN! · DETROIT LIONS! · JAHMYR GIBBS! · 95 YARD KICKOFF RETURN TOUCHDOWN! |
| Interception | INTERCEPTION! · BALTIMORE RAVENS! · KYLE HAMILTON! · PICKS OFF! · PATRICK MAHOMES! |
| Lost fumble | FUMBLE! · DALLAS COWBOYS! · MICAH PARSONS! · TAKES IT AWAY FROM! · SAQUON BARKLEY! |
| 20+ yard pass | BIG PLAY! · DETROIT LIONS! · JARED GOFF! · 47 YARD PASS TO! · SAM LAPORTA! |
| 20+ yard run | BIG PLAY! · DETROIT LIONS! · JAHMYR GIBBS! · 26 YARD RUN! |

The closers ("THAT'S YOUR GUY!", "BENCH HIM!") need a Sleeper league picked in Settings → Shouty.
Fantasy team names are never shouted.
