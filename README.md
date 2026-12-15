# Pouch

<p>
  <img src="icons/icon-cropped.svg" alt="Pouch Logo" width="48" align="left" style="margin-right: 12px;">
  <strong>A simple, privacy-focused Pocket alternative for saving links and reading them later.</strong><br>
  Like a kangaroo's pouch, it keeps your important links safe and close at hand.
</p>
<br clear="left">

[![Watch the demo](https://cdn.loom.com/sessions/thumbnails/fc2e73dae37b4f6a8e3668828bfc5154-95bd8745fb35d949-full-play.gif)](https://www.loom.com/share/fc2e73dae37b4f6a8e3668828bfc5154)

## Features

- **One-Click Save** - Click the Pouch icon and the current page is saved; tags are optional
- **Keyboard Shortcut** - Press `Alt+Shift+S` to save without opening the popup (change it at `chrome://extensions/shortcuts`)
- **Right-Click Save** - Save the current page or any link from the context menu; the toolbar icon flashes ✓ to confirm
- **Read Later** - Unread / Read / All views; mark links as read from the popup or the list (with undo)
- **Tag Organization** - Add tags to categorize your links for easy filtering
- **Smart Search** - Search across titles, URLs, and tags
- **Tag Sidebar** - Filter links by tags with a collapsible sidebar showing tag counts
- **Import/Export** - Export your links as JSON and import them back anytime
- **Pocket Import** - Migrate from Pocket using its CSV export; items you'd archived in Pocket come in as read
- **Undo Delete** - Accidentally deleted a link? Undo within 5 seconds
- **100% Local** - All data stays in your browser. No accounts, no servers, no tracking

## Privacy First

Pouch is designed with privacy as a core principle:

- **No external servers** - Your data never leaves your browser
- **No accounts required** - Start saving links immediately
- **No analytics or tracking** - We don't collect any data about your usage
- **Open source** - Inspect the code yourself

## Installation

### From Source (Developer Mode)

1. Clone or download this repository
2. Open Chrome and navigate to `chrome://extensions/`
3. Enable "Developer mode" in the top right
4. Click "Load unpacked" and select the project folder
5. The Pouch icon will appear in your toolbar

### Running Tests

```bash
npm install
npm test
```

## Future Roadmap

Potential features for future releases:
- **Browser Sync** - Sync links across devices using Chrome's built-in sync storage
- **Rich Previews** - Auto-fetch page descriptions and favicons
- **Collections** - Group links into named collections beyond tags
- **Dark Mode** - System-aware dark theme support
- **Firefox Support** - Port to Firefox using WebExtensions API

## License

MIT License - feel free to use, modify, and distribute.

---
