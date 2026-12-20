The link-preview image (og-image.png at the repo root, 1200x630) is card.html
rendered in headless Chrome. To redraw it after editing card.html:

  "$CHROME" --headless=new --remote-debugging-port=9333 &
  node tools/og/render.mjs "$PWD/tools/og/card.html" og-image.png

The <meta property="og:image"> tags are in src/01-head.html.
