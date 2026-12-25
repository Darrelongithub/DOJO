# DOJO

A football game trainer for a PS4 pad. The full brief is in [DOJO.md](DOJO.md), progress in [STATUS.md](STATUS.md).

## Run it on Fedora

```
sudo dnf install nodejs git
node -v                # needs 22.12 or newer
npm install
npm start
```

Open http://localhost:5173 in Chrome or Chromium, connect the pad, press any button. After the install only the AI coach and clip review need the internet.

**Chrome does not see the pad?** Use Chrome from an RPM. If yours is a Flatpak, it is sandboxed away from controllers; people report this fixes it, after a reboot:

```
flatpak --user override --filesystem=/run/udev:ro com.google.Chrome
```

No pad handy: the keyboard works (keys are on the start screen), and http://localhost:5173/?pad=fake adds a scripted pad in Settings.

## Optional: AI coach

`cp .env.example .env`, paste a free [Groq key](https://console.groq.com/keys) (coach) and a free [Gemini key](https://aistudio.google.com/apikey) (clips). No restart needed. Never switch on billing. Without keys DOJO uses its own rule-based coach.

## Work on it

`npm run dev` for live reload. `npm run check` runs types, lint, tests, build and the secret scan. `npm run e2e` needs Playwright, which is not installed by default.
