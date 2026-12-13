# Use-case screencasts

Silent 1920x1080 MP4 screencasts of the app with on-screen captions. One clip per use case, plus one combined clip per role. Recorded roles: **staff** (Rajesh Verma) and **owner** (Sanjay Seth). The karigar phone screen is not recorded yet.

Output: `videos/<role>/<NN-use-case>.mp4` and `videos/<role>/<role>-full.mp4` (MP4 files are git-ignored).

## Re-run

Needs Node 22+, Google Chrome, `ffmpeg`, and Postgres running (`npm run db:up`, Colima/Docker).

```sh
cd videos/scripts
npm install && npx playwright install ffmpeg   # once
./demo-up.sh                                   # private lane "v": web :3022, api :4022, database goldsmith_dev_v, reset to seed data
node run.mjs --role staff --base-url http://127.0.0.1:3022
./demo-up.sh                                   # reset again: the owner clips change data too
node run.mjs --role owner --base-url http://127.0.0.1:3022
./demo-down.sh
```

`demo-up.sh` never touches your normal dev servers or `goldsmith_dev`. It resets the lane database each time, which a full run needs: the clips add leads, a parcel and a sale. It also raises the sign-in rate limits for this throwaway api only. Staff password for the demo is `demo-counter-2026` (override with `JGD_STAFF_PASSWORD`). Owner password is `demo-owner-2026` (override with `JGD_OWNER_PASSWORD`). `demo-down.sh` also stops anything left listening on the lane's ports 3022 and 4022.

One clip: `node run.mjs --role staff --base-url http://127.0.0.1:3022 --only 07` (re-run `demo-up.sh` first if the clip changes data). `--pace 1.5` slows the pauses. `--headed` shows the browser. A full run takes about 8 minutes per role.
The owner clips depend on each other and on the seed: clip 04 scraps a piece, clip 05 turns the tag-edit code off, clip 07 adds a karigar, clip 08 adds a staff member, clip 09 adds a scale, and clips 06 and 11 show those results. Run the whole role after `demo-up.sh`; a single clip such as `--only 11` is fine when the earlier ones already ran on the same data. Clips that need a lead created (the `createLead` flow) are not in the owner set.

## Narrated versions
`node run.mjs --role owner --base-url http://127.0.0.1:3022 --narrate` (optional `--voice Rishi`, `--rate 165`) speaks every caption and title card with the macOS `say` voice, waits for each sentence to finish, and writes `<NN-name>-narrated.mp4` and `<role>-full-narrated.mp4` (H.264 plus AAC) next to the silent files, which stay as they are. Needs macOS. Reset with `demo-up.sh` before each role, as for the silent run. Narrated clips are longer than the silent ones because each caption holds until its sentence ends.

## Owner use cases
`videos/scripts/scenarios/owner/`: 1 sign in and read Decisions, 2 a parcel that will not add up, 3 a karigar stopped the line, 4 scrap request, 5 tag changes staff asked for, 6 metal pool, 7 karigars (allowance, add one), 8 staff directory (add, access review), 9 scales and the match rule, 10 shop settings, 11 security log. Report: `.agents/tasks/videos-owner/report.md`.

## Add a role

1. Add the role to `scripts/roles.json` (user name, phone, password variable).
2. Make the user able to sign in in `demo-up.sh` (`db:dev-password`).
3. Drop one file per use case into `scripts/scenarios/<role>/`, named `NN-name.mjs`:

```js
export default {
  title: 'Shown in every caption',
  freshLogin: false,            // true: clip starts signed out
  async run(s, { user }) {      // s = Stage (scripts/lib/stage.mjs)
    await s.goto('/stock');
    await s.card('Role · use case N', 'Title', 'One line of context');
    await s.say('What the viewer sees now');
    await s.click(s.page.getByRole('button', { name: '...' }));
  },
};
```

Then run `node run.mjs --role <role> ...`. Clips are sorted by file name and joined into `<role>-full.mp4`.
