# Opening trainer

Learn chess openings on a playable board, then practise them from memory. Missed lines come back for review, and clean ones return after 1, 3, 7, 16, 35 and 90 days.

- **Learn** steps through a line and explains the key moves.
- **Practice** plays the opponent's moves while you find yours. Wrong moves get a hint, then the answer.
- **Review** collects the lines that are due and hides their names.

It covers the Vienna and Italian, Alapin Sicilian and French Advance for White, and the Caro-Kann, Slav and King's Indian for Black.

## Run it

It is a static site with no build step. Browsers won't load it straight from the file system, so start a small server in this folder:

    python3 -m http.server 8000

Then open http://localhost:8000.

## Put it on GitHub Pages

In the repository, open **Settings > Pages**, choose **Deploy from a branch**, then `main` and `/ (root)`. On a free GitHub account the repository has to be public.

Progress is saved in each visitor's own browser. Nobody shares or sees anyone else's.

## Change the openings

Edit `openings.js`. A line looks like this, with the explanation in braces after its move:

    { id: 'my-line', name: 'My line', moves: 'e4 e5 Nf3 {Attacks e5.} Nc6' }

Keep a line's `id` when you edit it, because progress is stored by id. Run `npm run check` to confirm that every move is legal.

## Credits

- Move rules: [chess.js](https://github.com/jhlywa/chess.js) by Jeff Hlywa, BSD-2-Clause. The full text is in `licenses/chess.js.txt`.
- Pieces: the cburnett set by Colin M.L. Burnett, GPLv2 or later, taken from [Lichess](https://github.com/lichess-org/lila).
