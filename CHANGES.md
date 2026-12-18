# Changes

## Unreleased

### InDesign 2027
- Works with InDesign 2027 (22.0); tested on 2027 (22.0.1, German UI) and 2026 (21.4, English UI): 76/76 live tests on each.
- The server talks to `INDESIGN_APP_NAME` if set, else the newest running InDesign, else the newest installed one (was: always "Adobe InDesign 2026"). Re-checked every 10 s.
- Fixes for non-English InDesign (found with the German 2027): kerning (`$ID/Optical`, `$ID/Metrics`) and composer (`$ID/HL Composer`, `$ID/HL Single`) use key strings; the dashed/solid stroke styles use `$ID/Dashed` / `$ID/Solid`, and other built-in stroke styles accept the English or the German name; the PDF preset aliases (Print, PressQuality, Web, ...) also find the German preset names.
- `create_rectangle` / `create_ellipse` with `strokeColor: "None"` really remove the stroke (a document's default frame style may give new frames a 1 pt black stroke, as in a default German 2027).

### Speed
- **`batch`**: run a list of tool calls in one request. `steps: [{ tool, arguments }]` (at most 50), `continueOnError` (default false). Every step is validated before the first runs and goes through the same handler as a direct call, `confirmDestructive` included. `batch` and `execute_indesign_code` cannot be steps.
- **`INDESIGN_TOOLS`** environment variable: list only some tool groups (or single tools), so the model reads a shorter tool list. Groups: `documents`, `pages`, `inspect`, `masters`, `text`, `typography`, `styles`, `vector`, `fill`, `objects`, `images`, `colour`, `tables`, `layers`, `export`, `utilities`. Unset = all tools.

### Master pages
- `list_master_spreads`: `includeItems` (default true). Name, prefix, pages, parent master, pages using it, margins/columns, items with ids; pages without a master.
- `create_master_spread`: `prefix` (required, 1-4 characters), `name` (default "Master"), `pages` (1-10; default 2 for facing pages, else 1), `basedOn`.
- `rename_master_spread`: `master` (required), `newPrefix`, `newName`.
- `delete_master_spread`: `master` (required), `confirmDestructive` (required). Reports the pages left without a master.
- `apply_master_to_pages`: `master` (required; name, prefix or "none"), `pageRange` (positions, default "all").
- `set_master_margins_columns`: `master` (required), `masterSide` (both/left/right), `top`, `bottom`, `left`, `right` (mm), `columns`, `columnGutter` (mm).
- `override_master_item`: `pageIndex` (required), `itemId` or `all: true`. Returns the ids of the new page items.
- **New optional parameters `master`, `masterSide` (both/left/right, default both) and `layer`** on `create_text_frame`, `create_rectangle`, `create_ellipse`, `create_line` and `place_image`: create the item on a master page and/or a layer. All other parameters are unchanged.
- `add_page`: `masterPage` now accepts a prefix or "none" and fails with the list of masters if it does not exist (it was silently ignored); the result adds the page id, name and master.

### Page numbers, sections, text variables
- **Tokens** in `content` of `create_text_frame` / `edit_text_frame` and in `set_story` text: `<?page_number?>`, `<?next_page?>`, `<?previous_page?>`, `<?section_marker?>`, `<?last_page?>` (total pages: a "last page number" variable with document scope, found by type or created as "Total Pages"), `<?var:Name?>`. `<??` is a literal `<?`; any other `<?` is an error. `get_text_content` shows these characters as the same tokens.
- `set_page_numbering`: `pageIndex` (default 0), `startNumber` (omit to continue), `style` (arabic, upper_roman, lower_roman, upper_letters, lower_letters), `prefix`, `includePrefix`, `marker`.
- `list_sections`.
- `list_text_variables`.
- `create_text_variable`: `name`, `type` (custom_text, last_page_number, file_name, creation_date, modification_date, output_date, running_header_paragraph, running_header_character), `text`, `scope` (document/section), `format`, `style`, `textBefore`, `textAfter`.
- `insert_text_variable`: `variable`, `frameId` (or `pageIndex` + `frameIndex`), `position` (end/start) or `offset`.

### Document and text setup
- `list_languages`: `search`. Names (localised) with locale codes.
- `set_document_language`: `language` (name or code, e.g. `de_DE_2006`), `paragraphStyles` (default true), `existingText` (default true).
- `set_style_language`: `language`, `paragraphStyles`, `characterStyles`.
- `create_text_frame`: new `columns` (1-40) and `columnGutter` (mm).
- `thread_text_frames`: `frameIds` (at least 2, in reading order; frames after the first must be empty and unthreaded).
- `list_text_threads`: `includeSingle`.
- `set_story`: `frameId` (or `pageIndex` + `frameIndex`), `paragraphs: [{ style, text, characterStyle? }]`. Styles are checked first; reports overflow.

### Reliability
- InDesign scripts run asynchronously (no more blocking `execSync`), one at a time through the existing queue. A call the client cancelled while it was waiting never starts and says so. Timeout per script: `INDESIGN_TIMEOUT_MS` (default 120000); a timeout says the script may have partly run.
- Style, swatch, layer, master and variable lookups that fail list the valid names.
- Results of items on masters say `master=A-Master/left` instead of a page number.
