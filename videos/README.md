# Use-case screencasts

Silent 1920x1080 MP4 screencasts of the app with on-screen captions. One clip per use case, plus one combined clip per role. Only the **staff** role exists so far.

Output: `videos/staff/<NN-use-case>.mp4` and `videos/staff/staff-full.mp4` (MP4 files are git-ignored).

## Re-run

Needs Node 22+, Google Chrome, `ffmpeg`, and Postgres running (`npm run db:up`, Colima/Docker).

```sh
cd videos/scripts
npm install && npx playwright install ffmpeg   # once
./demo-up.sh                                   # private lane "v": web :3022, api :4022, database goldsmith_dev_v, reset to seed data
node run.mjs --role staff --base-url http://127.0.0.1:3022
./demo-down.sh
```

`demo-up.sh` never touches your normal dev servers or `goldsmith_dev`. It resets the lane database each time, which a full run needs: the clips add leads, a parcel and a sale. It also raises the sign-in rate limits for this throwaway api only. Staff password for the demo is `demo-counter-2026` (override with `JGD_STAFF_PASSWORD`).

One clip: `node run.mjs --role staff --base-url http://127.0.0.1:3022 --only 07` (re-run `demo-up.sh` first if the clip changes data). `--pace 1.5` slows the pauses. `--headed` shows the browser. A full run takes about 8 minutes.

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
