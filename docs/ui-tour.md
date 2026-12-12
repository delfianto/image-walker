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

![Castle image preview with a filmstrip, the generation prompt, model, and expanded sampler settings](screenshots/image-details.jpg)

Select an image to open its preview. Use the arrows, the filmstrip, or the
Left and Right arrow keys to move through the gallery. Press Escape or use the
close button to return. The download button saves the original file.

The **Details** panel puts the prompt and model near the top. Use **Copy** to
reuse a prompt and **Show full prompt** when the text is shortened. Expand the
negative prompt, sampler settings, or LoRA list as needed. File information
shows dimensions, format, size, modification time, and the folder.

When an image includes an editable ComfyUI workflow, its card offers the original
workflow JSON for download. An embedded API graph is available separately when
present. The DreamShaper screenshot shows Stable Diffusion generation metadata,
including the checkpoint, seed, and sampler.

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

[Back to setup instructions](../README.md#run-locally)
