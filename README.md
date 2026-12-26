# Opening trainer

Learn chess openings on a playable board, then practise them from memory. Missed lines come back for review, and clean ones return after 1, 3, 7, 16, 35 and 90 days.

- **Learn** steps through a line and explains the key moves.
- **Practice** plays the opponent's moves while you find yours. Wrong moves get a hint, then the answer.
- **Review** collects the lines that are due and hides their names.

It has 23 opening groups for White and Black, each with its main idea, goals and lines.

## A set from your own games

Enter a chess.com or lichess username, pick a period and the format you train for, and the trainer marks each opening to keep, repair or replace. The player data page shows rating over time, results by opening against what the ratings predict, and where the games leave the trainer's lines. It also shows what to work on first, quick losses that start the same way, and patterns in game length, clock use and sessions. Every format keeps its own profile, and the page names openings that are weak everywhere, only in fast games or only in slow ones. Openings with too few games in the chosen format borrow from the closest one, at a lower weight. On request, Stockfish checks the early moves a player repeats.

- The visitor's browser reads the games straight from the two sites' public APIs. There is no server, no account and no AI, and the games are kept only in that browser.
- Lichess sends about 30 games a second, so it is read up to 3,000 games at a time. Chess.com is read a month at a time, up to about 12,000 games.
- A line marked as left early isn't always a mistake. The engine check tells the two apart.
- Small samples are pulled towards "no difference" before anything is marked, and thin ones say so.

## Run it

It is a static site with no build step. Browsers won't load it straight from the file system, so start a small server in this folder:

    python3 -m http.server 8000

Then open http://localhost:8000.

## Put it on GitHub Pages

In the repository, open **Settings > Pages**, choose **Deploy from a branch**, then `main` and `/ (root)`. On a free GitHub account the repository has to be public.

Progress is saved in each visitor's own browser. Nobody shares or sees anyone else's.

## Change the openings

Edit `openings.js`. Which openings are suggested for whom is decided in `player.js`. A line looks like this, with the explanation in braces after its move:

    { id: 'my-line', name: 'My line', moves: 'e4 e5 Nf3 {Attacks e5.} Nc6' }

Keep a line's `id` when you edit it, because progress is stored by id. Then run `npm run stamp`, which versions the file links so visitors get the change straight away, and `npm run check`, which confirms that every move is legal.

## Credits

- Engine: [Stockfish.js 18](https://github.com/nmrugg/stockfish.js), lite single-threaded build, (c) Chess.com, LLC, GPLv3. The licence is in `engine/Copying.txt`.
- Move rules: [chess.js](https://github.com/jhlywa/chess.js) by Jeff Hlywa, BSD-2-Clause. The full text is in `licenses/chess.js.txt`.
- Pieces: the cburnett set by Colin M.L. Burnett, GPLv2 or later, taken from [Lichess](https://github.com/lichess-org/lila).
