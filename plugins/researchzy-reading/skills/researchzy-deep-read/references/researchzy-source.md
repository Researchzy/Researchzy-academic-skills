# Researchzy source acquisition for paper analysis

Use this reference before reading a paper closely or making a Paper Card from a
DOI, arXiv identifier, title, `corpusId`, or library `paperId`. The Researchzy tools come with the `researchzy` plugin and need a Researchzy
account; without them, use `researchzy-download` or a file the user supplies. This reference only retrieves the source; return
to the requesting skill afterward. Do not invoke skills recursively.

## Choose the source

- If the user supplied a local PDF, full text, or a reader `source_map.json`, use
  it directly. Reuse an existing verified download within the task.
- If the user only wants search results or bibliographic metadata, that is the
  `researchzy` skill's job (the `researchzy` plugin): stop after returning metadata. Do not create a reader
  or card. A request to analyse an identified paper includes retrieving its
  available full text, but does not request adding it to a library.
- If no full text is available yet and Researchzy tools are connected, use the
  actual tool schema. Pass exactly one of `doi`, `arxiv`, or `query` to
  `search_papers`. DOI resolver URLs go into `doi`; arXiv URLs go into `arxiv`;
  titles go into `query`. Do not attach keyword filters to identifier searches.
  For an already known ID, use `get_paper` with exactly one of `corpusId` or
  `paperId` when details are needed. Reuse existing metadata when sufficient.
- For title searches, inspect candidates before selecting a paper. Ask the user
  to choose if the title/author/year do not identify one clearly. An empty exact
  query means Researchzy did not find a record; it is not proof the paper does not
  exist. Never substitute a similarly titled paper for an unmatched DOI.

## Obtain and verify the files

1. Retain the actual title, authors, DOI/arXiv, year, venue and
   `hasReadablePdf`. This flag is a hint; a failed download must still be reported.
2. For a full-text request, call `get_paper_files` once for the selected
   paper to get its current files, including when the earlier hint was
   false. Use `{corpusId: ...}` for a corpus result or `{paperId: ...}` for a
   library result; never both. A library authorization failure must not be
   bypassed by retrying the same request as a corpus lookup. It returns `pdf`,
   `grobidTeiXml` and `pmcJatsXml`, each `null` when there is no such file; it
   never creates one. Each file's `source` says what it is: `Researchzy`, a
   signed URL with `expiresAt`; `PubMed Central`, a public link; or, for `pdf`
   only, `Open access`, an unchecked link, often on the publisher's site, with
   its `landingPageUrl`.
3. Download the PDF, and the TEI XML when it is not `null`, into the task
   workspace, a `Researchzy` link before its `expiresAt`.
   The GET request must not include Researchzy Authorization or Cookies.
   A URL alone is not a downloaded PDF. Verify the download: check HTTP success
   and actual PDF content, and compare `sizeBytes` and `fileHashSha256` or `fileHashMd5` when returned.
   An `Open access` link may answer with a web page instead of the PDF: then
   open its `landingPageUrl`, or use `researchzy-download`.
4. On expiry or HTTP 403 of a `Researchzy` link, refresh with `get_paper_files`
   once and retry once.
   Report a repeated failure using the actual `code`/`userMessage`. For an
   authorization failure, point to the host's Researchzy connection flow when one
   exists; never request a password, token or Cookie.
5. Hand back the verified local paths plus bibliographic metadata and source
   provenance. The `researchzy` skill's `scripts/tei_text.py` turns the TEI XML
   into `paper.md`, the text with `[[page N]]` lines and citations linked to
   `references.json`, the parsed reference list; read tables and formulas in the
   PDF. Do not store signed URLs or credentials in reading or card artifacts.
   Record which document version was actually available; an arXiv `vN` request
   does not guarantee Researchzy supplies that PDF version.

## Continue the requested analysis

- `researchzy-deep-read`: read the whole local PDF, including appendix and
  supplementary material when available, before writing the long-read. When
  there is a `paper.md` from the TEI XML, quote from it with its page, and use
  its linked citations and `references.json` to name the work a passage cites.
- `researchzy-paper-card`: prepare the local PDF or existing source map with its
  bundled `prepare_paper.py`; preserve its locator modes and run its auditor.
- Researchzy is optional for local inputs. When disconnected, or when a public
  corpus search has no record/PDF, explain the limitation and use
  `researchzy-download` for a lawful open-access copy or the user's publisher
  API keys, or a user-provided file.
  Label any partial result as partial. An authorization error does not authorize
  alternative access to private library content.
- PDF availability is not a reuse license. Follow the source's license and the
  host's content rules; when full reproduction/translation is not permitted,
  provide an original, source-grounded explanation with limited quotations.
