package io.github.iamandelib.cyberjuke.widget

/**
 * The widget's layout for its size on the home screen, as in the mockup's size family. Launchers
 * size cells differently (One UI: one row is 96 dp; AOSP: two rows are about 110–130 dp), so it
 * goes by what fits, not by cell count. Pure (WidgetLayoutTest).
 */
internal enum class WidgetLayout {
    /** One row (3×1, 4×1): title, artist and controls; the art too from 4×1 ([stripShowsArt]). */
    STRIP,

    /** Wide (4×2, 3×2): art on the left; title, artist, bar and controls beside it, centred on it. */
    CARD,

    /** About square (2×2, 3×3, 4×4): big art, with title, artist, bar and controls under it. */
    SQUARE;

    companion object {
        /** Below this height only one row of the layout fits. */
        private const val ROW_MAX_DP = 130f

        /** Narrower than this, the title and controls don't fit beside the art. */
        private const val WIDE_MIN_DP = 250f

        /** One row this wide has room for the art as well as the title. */
        private const val STRIP_ART_MIN_DP = 340f

        /** At least this tall for its width, the art can be big. */
        private const val SQUARE_RATIO = 0.7f

        /** The card's padding (each side) and the gap between the art and the text. */
        private const val CARD_PADDING_DP = 12f
        private const val CARD_GAP_DP = 12f

        /** The text beside the card's art keeps at least this width. */
        private const val CARD_TEXT_MIN_DP = 150f

        /**
         * The card's art at its biggest and smallest: about as tall as the title, artist, bar and
         * touch-sized buttons beside it (widget_juke_song), so they sit centred on it.
         */
        private const val CARD_ART_MAX_DP = 116f
        private const val CARD_ART_MIN_DP = 100f

        /** The card's square art: as tall as its text, smaller only to leave the text its room. */
        fun cardArtDp(widthDp: Float, heightDp: Float): Float =
            minOf(CARD_ART_MAX_DP, heightDp - 2 * CARD_PADDING_DP, widthDp - 2 * CARD_PADDING_DP - CARD_GAP_DP - CARD_TEXT_MIN_DP)
                .coerceAtLeast(CARD_ART_MIN_DP)

        /** Whether one row is wide enough for the art; narrower, the title has the room. */
        fun stripShowsArt(widthDp: Float): Boolean = widthDp >= STRIP_ART_MIN_DP

        /** The sleep timer's time beside its zZ: everywhere but the smallest strip, where zZ shows alone (maintainer, 2026-12-11). */
        fun sleepShowsTime(layout: WidgetLayout, widthDp: Float): Boolean = layout != STRIP || stripShowsArt(widthDp)

        fun of(widthDp: Float, heightDp: Float): WidgetLayout = when {
            heightDp < ROW_MAX_DP -> STRIP
            widthDp < WIDE_MIN_DP || heightDp >= SQUARE_RATIO * widthDp -> SQUARE
            else -> CARD
        }
    }
}
