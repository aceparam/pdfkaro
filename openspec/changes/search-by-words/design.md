# Design

## Decisions

1. **The words are tried only when the phrase finds nothing in any group.** Trying them always would widen searches that work: "pdf to jpg" would list JPG to PDF and Image to PDF too.
2. **A typed word must begin a word.** "word" does not find "password", and a half-typed last word still narrows the list as the visitor types.
3. **Every word is needed.** With any one enough, "remove password" would list Delete pages as well.
4. **Words are runs of letters, marks and digits.** Anything else typed is a gap, and a phrase of only such marks finds nothing. The pattern that splits text is fixed; none is built from what is typed.

## Left for later

"unlock", "split pages" and "remove the password" still find nothing. They need search words on each tool, which is a registry change with page text for the owner.

## Review

Stage 1 and stage 2 of the review panel were not run: the owner declined the panel's launch on 22 Dec 2026. The panel is needed before a pull request.
