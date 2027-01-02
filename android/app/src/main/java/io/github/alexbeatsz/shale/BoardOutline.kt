package io.github.alexbeatsz.shale

import android.util.Base64
import androidx.ink.geometry.MutableVec
import androidx.ink.strokes.Stroke
import java.io.ByteArrayOutputStream
import kotlin.math.roundToInt

/** Mojian SharedStrokeCodec.encode: retain the completed AndroidX filled contours.
 * Stroke geometry is already in document units relative to the quantized DOWN origin.
 * Store vertex counts and zigzag deltas at 1/64 board unit instead of decimal SVG strings.
 */
internal fun encodeOutline(stroke: Stroke): String {
    val bytes = ByteArrayOutputStream()
    fun write(value: Int) {
        var n = value
        while (n >= 128) {
            bytes.write(128 or (n and 127))
            n = n ushr 7
        }
        bytes.write(n)
    }
    fun delta(value: Int) = write((value shl 1) xor (value shr 31))
    val position = MutableVec()
    val geometry = stroke.shape
    var lastX = 0
    var lastY = 0
    for (group in 0 until geometry.getRenderGroupCount()) for (contour in 0 until geometry.getOutlineCount(group)) {
        val count = geometry.getOutlineVertexCount(group, contour)
        if (count < 3) continue
        write(count)
        for (vertex in 0 until count) {
            geometry.populateOutlinePosition(group, contour, vertex, position)
            val x = (position.x * 64.0).roundToInt()
            val y = (position.y * 64.0).roundToInt()
            delta(x - lastX)
            delta(y - lastY)
            lastX = x
            lastY = y
        }
    }
    return Base64.encodeToString(bytes.toByteArray(), Base64.NO_WRAP)
}
