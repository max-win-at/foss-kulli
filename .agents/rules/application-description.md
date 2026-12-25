---
trigger: model_decision
description: When planning features
---

# Foss Kulli

> A sticky note SPA PWA for desktop and mobile browsers

## Idea

Foss Kulli is an area for placing digital sticky notes like simple texts and links.

- When on the page, starting to type will spawn a new sticky note.
- - Pressing enter will accept it.
- - Pressing esc or taping or clicking the empty area will discard it.
- When on page pressing the `paste` shortcut will create a new sticky note with the clipboard content
- When selecting an exsting sticky note an edit item and drag item handle appears bottom right and a delete item handle appears bottom left.
- Dragging one note onto another stacks them. In addition to the already existing, a toggle through note stack, unstack, and merge stack to single note handle appears
- While dragging only the drag handle remains visible
- Selecting a note also shows a pin handle (between delete and drag) and a row of color preset swatches below the handles
- - The swatches apply a preset color to the note (yellow is the default); the color is persisted with the note
- - The pin handle pins/unpins the note; pinned notes show a small pin icon in their date header
- The search popup contains a row of color filter chips in addition to the text input
- - Multiple colors can be active (OR); the color filter combines with the text query (AND)
- - Pinned notes are exempt from filtering and are displayed first in the filtered flow layout
- - The color filter persists while the popup is closed (a count badge on the search FAB shows it); a page reload resets it
- - Creating a note while the color filter is active auto-pins it, so it does not vanish on confirmation
- - When a filter hides every note, the board shows an empty state with a "Clear filters" button
