package io.github.iamandelib.cyberjuke.widget

/**
 * The widget's layout for its size on the home screen, as in the mockup's size family. Launchers
 * size cells differently (One UI: one row is 96 dp; AOSP: two rows are about 110–130 dp), so it
 * goes by what fits, not by cell count. Pure (WidgetLayoutTest).
 */
internal enum class WidgetLayout {
    /** One row, narrow (2×1): art and controls. */
    SMALL,

    /** One row, wide (4×1): art, title, artist, controls. */
    STRIP,

    /** Wide (4×2, 3×2): art on the left; title, artist, bar and controls beside it. */
    CARD,

    /** About square (2×2, 3×3, 4×4): big art, with title, bar and controls under it. */
    SQUARE;

    companion object {
        /** Below this height only one row of the layout fits. */
        private const val ROW_MAX_DP = 130f

        /** Narrower than this, the title and controls don't fit beside the art. */
        private const val WIDE_MIN_DP = 250f

        /** At least this tall for its width, the art can be big. */
        private const val SQUARE_RATIO = 0.7f

        /** The card's padding (each side) and the gap between the art and the text. */
        const val CARD_PADDING_DP = 12f
        const val CARD_GAP_DP = 12f

        /** The text beside the card's art keeps at least this width. */
        private const val CARD_TEXT_MIN_DP = 150f

        /**
         * The card's art at its smallest, and its text column's height before Android 12: room for
         * title, artist, bar and touch-sized buttons (widget_juke_song).
         */
        const val CARD_ART_MIN_DP = 106f

        /**
         * The card's square art, as tall as the card allows (so the text beside it lines up with
         * its top and bottom), but leaving the text its room.
         */
        fun cardArtDp(widthDp: Float, heightDp: Float): Float =
            minOf(heightDp - 2 * CARD_PADDING_DP, widthDp - 2 * CARD_PADDING_DP - CARD_GAP_DP - CARD_TEXT_MIN_DP)
                .coerceAtLeast(CARD_ART_MIN_DP)

        fun of(widthDp: Float, heightDp: Float): WidgetLayout = when {
            heightDp < ROW_MAX_DP -> if (widthDp < WIDE_MIN_DP) SMALL else STRIP
            widthDp < WIDE_MIN_DP || heightDp >= SQUARE_RATIO * widthDp -> SQUARE
            else -> CARD
        }
    }
}
