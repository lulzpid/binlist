# binlist

BIN lookup CLI in TypeScript, with the binlist-data dataset in SQLite

![A card's BIN resolving to an issuer lookup response](docs/hero.jpg)

`binlist` downloads the open [binlist-data](https://github.com/Techbuddie-Solutions/binlist-data)
dataset once, stores it in a local SQLite file, and answers lookups offline in about 35 ms.

## What's a BIN?

A BIN (bank identification number) is the leading 6 to 8 digits of a card number. ISO/IEC 7812
calls the same thing an issuer identification number (IIN); "BIN" is the industry shorthand.

Those digits are not random. Card schemes allocate ranges to the banks and processors that issue
cards, and the leading digits encode the scheme and the product line, so a BIN is really a routing
label. Networks use it to send an authorization to the right issuer and apply that issuer's
interchange and rules; merchants use it to show the card brand, choose a currency of settlement,
and score a transaction before the full number leaves the browser.

What a BIN tells you: the issuing institution, its country and contact details, the card brand, and
whether the product is credit, debit or prepaid.

What it does not tell you: anything about the cardholder. A bank can put every card in a product
line behind one BIN, so a match identifies a _class_ of cards, not an account. The issuer of record
is also not always the name on the card — co-branded, white-label and agent-banking programs put a
retailer or fintech in front of a sponsoring bank, and ranges get reassigned as issuers merge.

Cybercriminals also use BINs to select stolen card numbers, favoring ranges they believe are more
likely to approve fraudulent purchases or less likely to trigger 3-D Secure checks such as Verified
by Visa (VBV) or Mastercard SecureCode (MSC). Those outcomes are not BIN properties: issuers,
merchants and risk engines make authorization and authentication decisions for each transaction.

## Requirements

- Node.js 24 or later. The CLI uses the built-in `node:sqlite` module, so it has no runtime
  dependencies.
- [aube](https://aube.jdx.dev) for development.

## Install

```sh
aube install
aubr build
ln -s "$PWD/dist/bin.mjs" ~/.local/bin/binlist
```

## Usage

```sh
binlist 457173                          # look up a BIN
binlist "4242 4242 4242 4242" 378282    # card numbers and many inputs
binlist 457173 --json                   # JSON output
binlist search --issuer jyske --country DK --limit 5
binlist update                          # refresh the dataset
binlist info                            # database path and metadata
```

The first lookup downloads the dataset (about 42 MB) and builds the database. `binlist update`
sends the stored ETag, so it downloads again only when the dataset changed. `--force` always
downloads.

### Lookup rules

- The longest BIN that is a prefix of the input wins. The dataset has 8-digit, 6-digit and a
  few 5-digit BINs.
- Leading zeros are significant. `021502` and `21502` are different BINs.
- Input of 12 digits or more also gets a Luhn check.
- Only the first 8 digits of the input appear in the output. The full card number stays out of
  it.

### Exit codes

| Code | Meaning       |
| ---- | ------------- |
| 0    | Match found   |
| 1    | No match      |
| 2    | Usage error   |
| 3    | Other failure |

### Database location

`--db <path>`, then `$BINLIST_DB`, then `$XDG_DATA_HOME/binlist/bins.db`, then
`~/.local/share/binlist/bins.db`. A rebuild writes a temporary file and renames it, so a failed
download keeps the old database.

## Development

```sh
aubr dev 457173   # run from source with tsx
aubr test         # vitest
aubr check        # format check, lint, types, tests, build
```

The bundle comes from [tsdown](https://tsdown.dev). builds.sr.ht runs `aubr check` on each push
(`.build.yml`).

## Data

The dataset is [binlist-data](https://github.com/Techbuddie-Solutions/binlist-data) by Techbuddie
Solutions, licensed CC BY 4.0. It merges
[iannuttall/binlist-data](https://github.com/iannuttall/binlist-data) by Ian Nuttall and
[venelinkochev/bin-list-data](https://github.com/venelinkochev/bin-list-data) by Venelin Kochev,
both CC BY 4.0. The data is aggregated public data. Do not use it as the only basis for a
payment, fraud or compliance decision.

## License

The Unlicense, for the code. See [LICENSE.md](LICENSE.md).
