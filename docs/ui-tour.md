# Image Walker UI tour

The screens in this tour show the DreamShaper reference collection. To follow
along with the same collection on a local installation that has it, open
[DreamShaper](http://127.0.0.1:5174/folders/reference/dreamshaper). You can use
the same controls with any folder in your configured library.

## 1. Open a folder

![DreamShaper folder view with folder covers, file counts, and the sidebar](screenshots/dreamshaper.jpg)

**Folders** is the default view. A folder card opens that folder. Its cover
previews an image from the folder or one of its descendants, and the count
includes media in those descendants. Images directly inside the current folder
appear below its subfolders.

Use the sidebar to jump to a top-level folder. The breadcrumb above the title
links back to each parent. The arrow beside it goes up one level. You can also
use your browser’s Back and Forward buttons.

A folder URL can be bookmarked or shared with someone using the same library.
It includes the selected view and any active search or filters.

## 2. Browse in Feed or Wall

Switch views in the sidebar while staying inside the current folder.

| View        | What you see                                                                             |
| ----------- | ---------------------------------------------------------------------------------------- |
| **Folders** | Subfolders, followed by the images and videos directly inside the current folder         |
| **Feed**    | Media in the current folder and its descendants, grouped under clickable folder headings |
| **Wall**    | A continuous grid of the same media, newest first, with compact tiles and minimal gaps   |

Feed and Wall load more items as you scroll. Select a tile in either view to open
the same full-size preview.

### Feed

![Feed groups DreamShaper images under their folder paths and shows filenames](screenshots/feed.jpg)

### Wall

![Wall displays DreamShaper media in a continuous grid without headings or filenames](screenshots/wall.jpg)

## 3. Search and filter

Choose **Both**, **Images**, or **Videos** to narrow results by media type.
Enter words in **Search prompts** and press Enter to search embedded prompt text
in the current folder and all its descendants. The media type combines with
the prompt search and other filters.

![Filter media dialog with the Samplers category and matching image counts](screenshots/filters.jpg)

1. Open **Filters** and choose **Models**, **LoRAs**, **Samplers**, **Workflows**,
   or **Sources**.
2. Type into the field beneath the categories to find a value in that category.
   The number beside each option shows how many images match it within the
   current scope, taking the prompt search and other categories into account.
3. Check the values you want, then choose **Apply filters**. The selections
   appear above the gallery. Remove one selection with its × button or choose
   **Clear all** to return to regular browsing.

An image can match **any** selected value within a category. It must match
**each** selected category when you combine them. For example, two selected
models and one LoRA find images from either model that also use that LoRA.

Filter values come from the image metadata already indexed in SQLite. More
options can appear while indexing runs. Images without matching metadata still
appear in regular browsing.

## 4. Inspect an image

![Castle image preview with a Civitai-linked model, version, hash, and Raw data action](screenshots/image-details.jpg)

Select an image to open its preview. Use the arrows, the filmstrip, or the
Left and Right arrow keys to move through the gallery. Press Escape or use the
close button to return. The download button saves the original file.

The **Details** panel puts the prompt and model near the top. The model list
shows the checkpoint first, followed by LoRAs and supporting assets. Versions
and hashes sit on the right side of each row. Long model names are shortened
with an ellipsis; hover a name to see the full value. When Image Walker can
identify the model on Civitai, the name becomes a link with an external-link
icon. The link tooltip keeps the local model name and identifies the Civitai
model page.

![Raw data view showing the details response as formatted JSON](screenshots/raw-data.jpg)

Choose **Raw data** to replace the normal details with the complete API response
as pretty-printed JSON. This exposes fields that are not shown in the regular
panel, including ADetailer, Hires, ControlNet, and other extra settings. Choose
**Details** to return, or **Copy** to copy the JSON.

Model links come from three sources:

1. Civitai resource metadata embedded in the image.
2. ComfyUI model sidecars (`*.metadata.json`) next to local model files.
3. A Civitai model lookup by hash.

Civitai lookups run in the background when folder pages are browsed and while
generation metadata is indexed. When a lookup is unavailable, the model name
stays plain and the rest of the details panel still works. Set
`IMAGE_WALKER_CIVITAI_LOOKUP=0` to disable outbound lookups entirely.

Civitai gallery downloads sometimes store model information in a folder-level
`metadata.json` instead of each image. Image Walker reads that manifest too, so
albums such as DreamShaper still show the model link and hash when the
individual image has no embedded model name. Images with no generation metadata
at all show the album model by itself.

Use **Copy** to reuse a prompt and **Show full prompt** when the text is
shortened. Expand the negative prompt, sampler settings, or text encoder/VAE
list as needed. File information shows dimensions, format, size, modification
time, and the folder.

When an image includes an editable ComfyUI workflow, its card offers the original
workflow JSON for download. An embedded API graph is available separately when
present.

Videos show a frame from the clip with a play icon. Playback starts when you open
a video. If the browser blocks playback with sound, it starts muted when allowed.
Check duration, frame rate, resolution, and codecs in **File information**. When the exporter saves generation metadata in the video,
its prompt and workflow are available in the same details panel and can be
searched or filtered alongside images.

## 5. Use the gallery on a narrow screen

![DreamShaper on a phone in light mode, with the view switcher in the left icon rail](screenshots/mobile-light.jpg)

The sidebar becomes an icon rail on narrow screens. The three view icons remain
available, and image details sit below the preview. Use the sun or moon at the
bottom of the sidebar to switch themes. Image Walker follows the system setting
until you choose a theme, then remembers your choice in that browser.

## 6. Add media and refresh

Open **Folder info** to see the current folder’s location on the server. Copy
images or videos into that folder through your normal file workflow, then use
the refresh icon beside **Folder info** to scan again. Metadata is indexed in the
background, so new images can appear before their generation fields are
searchable.

## 7. Civitai model metadata

For local ComfyUI models, point `IMAGE_WALKER_MODELS` at the folder containing
your model directories (or leave it unset when the default `models` folder sits
next to `IMAGE_WALKER_LIBRARY`). Image Walker reads the `*.metadata.json`
sidecars for model names, versions, Civitai model/version IDs, and hashes.

For Civitai gallery downloads, a folder-level `metadata.json` can supply the
model even when the images themselves do not. Images without a recorded model
hash still show the album’s checkpoint and link.

Civitai lookups are enabled by default. Set `IMAGE_WALKER_CIVITAI_LOOKUP=0` to
keep model hashes local and leave model names unlinked.

[Back to setup instructions](../README.md#run-locally)

## 8. Select and favorite media

Use the circle on a tile to start selecting. Click more tiles or Shift-click
the end of a range. **Select loaded** includes only the pages already loaded.
The eye opens a preview while selecting. Press Escape to close a preview,
then Escape again to clear selection. Changing folder, view or filters clears
ordinary selection.

Use the heart on a tile or in the preview for one file. Use **Add to favorites**
or **Remove from favorites** for a group. Choose **Favorites** in the sidebar
to filter the current folder and its descendants, including videos. These
choices are shared by everyone using this server. See the [backup and file
identity notes](../README.md#favorites-and-backups) before moving media.

## 9. Inspect and compare images

Zoom with the wheel, pinch or use the zoom buttons. The percentage button
sets actual size. **Fit** resets zoom and position. Drag a zoomed image to pan.
With the image focused, use + and − to zoom, 1 for actual size and 0 to fit.
Use the arrows to pan when zoomed. Drag the details divider on desktop or
focus it and press Left or Right. Fullscreen hides details until you exit.
**Copy generation settings** includes recorded prompts, model references
and sampling passes. It works offline, as do favorites and comparison.

![Comparison showing prompt changes in two test images](screenshots/comparison.jpg)

Select two to four images and choose **Compare**. To compare across folders, open
the first image and choose **Pin for comparison**. Close the preview and
repeat in another folder. Choose **Open comparison** in the bottom bar.
Pins last until you remove them, reload the page or change libraries.

Use **Link zoom and pan** to inspect the same relative area in both images.
On a phone, switch between the labeled images. **Swap** reverses the comparison.
Open **Sampling** to see changed settings. Turn off **Only show differences**
to include unchanged fields. Missing data is labeled unavailable. Matching
workflow summaries do not guarantee matching graphs. **Replace** removes
an image so you can pin another.

## 10. Customize the gallery

Choose **Display settings** beside search. Adjust thumbnail size for the current
view or show model names and dimensions from the background index. Newly added
files may need a refresh after indexing finishes. In Wall, **Masonry layout**
fits images into columns in newest-first order. **Reset** restores the current
view's size and the shared display options. Use **Collapse sidebar** on desktop
for more room. Display choices stay in this browser.

## 11. Review a batch or play a slideshow

Compare up to four images. Choose a **Reference** and a **Candidate** to set
the pair used for differences. Other panes use thumbnails until selected.
Choose **Before / after** to overlay the pair. Drag the divider or focus the
range control and use the arrow keys. **Reset split** returns to halfway.
The images keep their proportions, so differently shaped images may have
padding. Choose **Show grid** to return.

From an image preview, choose the interval beside **Play slideshow**. Playback
starts from the current image, skips videos and continues across pages. The
timer waits for each image to load. Zooming, changing items manually or hiding
the tab pauses playback. Closing the preview stops playback.

## 12. Organize

Select tiles and choose **Organize selection** or use **Organize** in a preview.
Choose a rating or create a tag or collection, then add the selection. The
assigned count shows mixed selections. Names are trimmed, normalized to Unicode
NFC, limited to 80 characters and compared in lowercase within each category.
Use **Organize** without a selection to filter by rating or group. Counts and
covers describe the entire library. Clicking a group searches the current
folder and descendants. Choose **Entire library** to widen the search.

## 13. Advanced search

Open **Advanced search** to combine terms such as
`model:"Oak" steps:>20 filename:"sunset" after:2026-01-01`. Escape quotes
and backslashes with a backslash. Comparisons accept =, <, <=, > or >=.
Dates are UTC midnight, inclusive for after and exclusive for before.
Repeated conditions on one field match any value. Seed and steps must match
one recorded pass. Ambiguous multiple-output passes are excluded.
The regular search box treats colons as ordinary prompt text.

Save a search or smart collection to reopen its current folder, view and
filters against the live index. Open a saved entry, then reopen Advanced search
to edit and update it. Optional local history keeps the last 20 submissions.

## 14. Model explorer

**Models** groups indexed references in the current results by hash or linked
version, falling back to name and version. Search or filter by kind. **Details**
shows common samplers, LoRAs and any available trigger words. Album associations
are counted separately. Select the item count for the matching gallery.

## 15. Reuse a prompt

In generation details, choose **Save prompt**. Review the selected text and
sampling passes and add a title, notes or comma-separated tags. Workflow
copies are optional. The original editable workflow is saved separately from
the API graph. Snapshots including a workflow are limited to 5 MiB.

Use **Prompts** to search shared snapshots, filter by tag, copy settings, edit
notes or delete entries. Open source is available while the indexed revision
still matches. Saved text and explicitly copied workflows survive replacement.

## 16. Review and keyboard controls

Open **Recently viewed** to enable browser-local history, clear it or disable
single-key shortcuts. History holds up to 50 file references per library.
Focus a tile or open a preview and press F to favorite, C to pin, or a number
from 1 through 5 to rate. I toggles preview details. Press / to focus search.
These shortcuts leave text fields and video controls alone.

## 17. Duplicate review

Choose **Duplicates**, then **Scan for duplicates**. A single background job
checks files of matching sizes with SHA-256 and compares a 64-bit grayscale
difference hash for images. Pause and resume to reuse completed work. Results
follow the current folder and filters. Each pair in an exact group is shown
against a representative. **Dismiss pair** hides that pair for those file
versions. **Compare** opens the viewer. The scan never removes files.

In a seven-file local test the scan found the identical pair, flagged the
recompressed, resized and desaturated versions as possible matches and did
not match a different screenshot. It missed a center crop. The four-bit
threshold and bounded candidates per hash band trade recall for speed. Flat
images can match by coincidence. Fingerprints use up to 128 text bytes per
file plus paths, versions and SQLite overhead. Scans read local files only.

## 18. Analytics

**Analytics** summarizes the active folder, filters and current index. Select
a value to open its gallery. Counts use distinct files, exclude album-only
model references and group modification timestamps by UTC month. The longest
side is measured after orientation. Tables show up to 30 values. Counts are
recalculated when the panel opens or you choose **Refresh counts**.

## 19. Check local models

In **Models**, choose **Details** and **Check local inventory**. The server
looks for local weights and checks their metadata sidecars. **Available**
means a matching hash prefix or version was recorded. This is a sidecar
match, not a verification of weight bytes. A name alone gives **Possible
match**. Incomplete evidence or inaccessible directories give **Unknown**.
**Missing** requires a specific reference and a complete search. A rescan
refreshes sidecar information without downloading or executing any weights.
