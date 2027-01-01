# Component styling audit

The gallery, preview and workspace share the Slidebox themes in [src/style.css](../src/style.css).
Both themes use a one-pixel daisyUI border and flat controls. Without the shared
`--border` and `--depth` values, default buttons rendered with a heavy outline
in Chromium. Adjacent buttons in the generation panel made the effect especially visible.

## Patterns to reuse

| Purpose                           | Existing pattern                                                    | Example                               |
| --------------------------------- | ------------------------------------------------------------------- | ------------------------------------- |
| Submit a form or confirm a choice | `btn btn-primary btn-sm`                                            | Save snapshot, Apply filters          |
| Secondary action                  | `btn btn-sm` with the shared surface, border and hover state        | Swap, Add condition                   |
| Inline action                     | `btn btn-ghost btn-xs` with a 14 px Lucide icon when useful         | Save prompt, Copy generation settings |
| Icon control                      | `btn btn-ghost btn-sm btn-square` with an accessible name           | Close panel                           |
| Open a workspace record           | `record-link` on a button                                           | Prompt title, recent file path        |
| Destructive action                | Ghost button with `text-error` and an explicit verb                 | Delete entry                          |
| Selected option                   | Bind `aria-pressed` or use `aria-current="page"` for navigation     | Rating, active library                |
| Group related actions             | `tool-row` in workspaces and `detail-actions` in generation details | Search, workflow handoff              |

Native dialogs share the surface, outline, radius, shadow and backdrop. Keep sizing,
scrolling and layout in the component. Use the shared input and select styles for
workspace forms. Keep the media canvas, filmstrip, navigation arrows and zoom controls
visually distinct so they remain legible against the image.

## Visual checks

- Switch between light and dark themes at 320, 390 and 1280 CSS pixels.
- Open a generated image. Check Save prompt, Copy generation settings, feedback
  after copying and the prompt form. Tab between controls and check the focus ring.
- Open the sidebar panels, Folder info and Display settings. Check long names,
  selected options, disabled actions and wrapping without horizontal scrolling.
- Select and pin images. Check the action bar, comparison panes, image switcher
  and before/after controls. Return to the gallery with Escape.
