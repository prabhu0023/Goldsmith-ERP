# Stone slip on the tag page

The tag page has one weight box per stone type, in the order of the paper weight slip: Stones, Pearls, Beads, Lab stones, White stone / AD, Coral, Lab beads, Special green / red, and for Kundan pieces only Real emerald, Uncut, Real ruby, Kundan weight (the old tag's KW) and Wax.

- All weights are in grams. The boxes, including wax, add up to the stone weight, and that total is taken off the gross to give the pure gold.
- The server refuses a save where the lines and wax do not add up to the stone weight, or list a type twice.
- The Kundan-only lines show only when the piece's style is named Kundan.
- The owner can add stone types in Shop settings; they appear in the grid automatically.
- Run `npm run db:migrate` so existing shops get the slip types. Types a shop already had are kept and moved up; unused carat types switch to grams.
- The tag page has no Name or Setting pcs / Number of stones field: the name on the tag is the kind of item, and a re-tag keeps the name and stone count saved before.
