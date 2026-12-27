# syntax=docker/dockerfile:1

# Runtime base for Image Walker: Alpine, a trimmed FFmpeg shared build, and the
# Bun runtime. Nothing here changes when only the app changes, so this image is
# built and pushed on its own and the app image builds on top of it.
#
#   docker build -f docker/base.Dockerfile \
#     -t ghcr.io/delfianto/image-walker-base:latest .

FROM oven/bun:1.5.0-alpine AS bun

FROM alpine:3.25.1 AS ffmpeg
RUN --mount=type=cache,target=/var/cache/apk \
    apk add --no-cache build-base nasm pkgconf dav1d-dev libwebp-dev zlib-dev
ADD --checksum=sha256:1a4d394ae63d190a526cd052eb4415c156b5c5e2df37efab41a7de0b8fde2433 https://ffmpeg.org/releases/ffmpeg-9.1.tar.xz /tmp/ffmpeg.tar.xz
RUN tar -xJf /tmp/ffmpeg.tar.xz -C /tmp
WORKDIR /tmp/ffmpeg-9.1
# Decode the video codecs the gallery accepts (MP4/MOV/WebM/M4V) and encode
# only the WebP poster plus the smoke-test formats. Audio decoders are not
# needed: probes read stream headers and posters are rendered with `-an`.
RUN ./configure \
      --prefix=/usr/local --enable-small --disable-autodetect --disable-debug --disable-doc \
      --enable-zlib --enable-libdav1d --enable-libwebp \
      --disable-static --enable-shared --disable-ffplay --disable-network --disable-everything \
      --disable-decoders \
      --enable-decoder=h264,hevc,mpeg4,mjpeg,png,webp,prores,vp8,vp9,libdav1d,wrapped_avframe \
      --disable-parsers \
      --enable-parser=h264,hevc,av1,mpeg4video,mjpeg,png,vp8,vp9 \
      --disable-demuxers --enable-demuxer=mov,matroska \
      --disable-muxers --enable-muxer=image2pipe,mp4 \
      --disable-protocols --enable-protocol=file,pipe \
      --disable-encoders --enable-encoder=libwebp,png,mpeg4,wrapped_avframe \
      --disable-filters \
      --enable-filter=scale,setsar,format,aformat,trim,atrim,transpose,hflip,vflip,rotate,color \
      --disable-indevs --enable-indev=lavfi \
    && make -j"$(nproc)" install

FROM alpine:3.25.1

LABEL org.opencontainers.image.title="Image Walker base" \
      org.opencontainers.image.source="https://github.com/delfianto/image-walker" \
      org.opencontainers.image.description="Runtime base with FFmpeg and Bun for Image Walker"

RUN --mount=type=cache,target=/var/cache/apk \
    apk add --no-cache dav1d libwebp libwebpmux libstdc++ zlib \
    && addgroup -S -g 1000 walker \
    && adduser -S -D -H -u 1000 -G walker walker \
    && mkdir -p /data /media \
    && chown walker:walker /data

# Copy the directory, not a glob: a wildcard COPY dereferences symlinks and
# stores three full copies of every versioned library.
COPY --from=ffmpeg /usr/local/lib/ /usr/local/lib/
COPY --from=ffmpeg /usr/local/bin/ffmpeg /usr/local/bin/ffprobe /usr/local/bin/
COPY --from=ffmpeg /tmp/ffmpeg-9.1/COPYING.LGPLv2.1 /usr/share/licenses/ffmpeg/COPYING.LGPLv2.1
COPY --from=bun /usr/local/bin/bun /usr/local/bin/bun

ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=4180 \
    IMAGE_WALKER_LIBRARY=/media \
    IMAGE_WALKER_DATA=/data

WORKDIR /app
EXPOSE 4180
