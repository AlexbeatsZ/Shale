package io.github.alexbeatsz.shale

import android.annotation.SuppressLint
import androidx.ink.brush.Brush
import androidx.ink.brush.BrushBehavior
import androidx.ink.brush.BrushFamily
import androidx.ink.brush.BrushTip
import androidx.ink.brush.EasingFunction
import androidx.ink.brush.ExperimentalInkCustomBrushApi
import androidx.ink.brush.InputToolType
import androidx.ink.brush.StockBrushes
import androidx.ink.geometry.ImmutableVec
import org.json.JSONObject
import kotlin.math.pow
import kotlin.math.roundToLong

/** Mojian BrushProfiles / fountain-v2, expressed in physical pixels for the WebView overlay.
 * The persisted brush stays in Shale units. No predicted point enters the document. */
internal data class BoardBrush(val size: Float, val color: Int, val fountain: Boolean,
    val pressure: Int, val flow: Int, val stability: Int) {
    constructor(spec: JSONObject) : this(spec.getDouble("size").toFloat(), spec.getInt("color"),
        spec.getString("preset") == "notein", spec.getInt("pressure"), spec.getInt("flow"), spec.getInt("stability"))

    @SuppressLint("RestrictedApi")
    @OptIn(ExperimentalInkCustomBrushApi::class)
    fun create(): Brush {
        require(size in .01f..1024f && pressure in 0..400 && flow in 0..200 && stability in 0..100)
        val behaviors = mutableListOf(StockBrushes.predictionFadeOutBehavior)
        val gamma = pressure / 100f
        if (fountain) {
            val curve = if (pressure == 0) listOf(ImmutableVec(0f, 1f)) else (1..15).map {
                val x = it / 16f
                ImmutableVec(x, x.pow(gamma))
            }
            behaviors += BrushBehavior(
                source = BrushBehavior.Source.NORMALIZED_PRESSURE, target = BrushBehavior.Target.SIZE_MULTIPLIER,
                sourceValueRangeStart = 0f, sourceValueRangeEnd = 1f,
                targetModifierRangeStart = 0f, targetModifierRangeEnd = 1.4f,
                responseCurve = EasingFunction.Linear(curve), enabledToolTypes = setOf(InputToolType.STYLUS))
            if (flow != 0) {
                val thinning = floatArrayOf(0f, .08f, .15f, .23f, .46f, .69f)
                behaviors += BrushBehavior(
                    source = BrushBehavior.Source.INPUT_SPEED_IN_CENTIMETERS_PER_SECOND,
                    target = BrushBehavior.Target.SIZE_MULTIPLIER,
                    sourceValueRangeStart = 0f, sourceValueRangeEnd = 64f,
                    targetModifierRangeStart = 1f, targetModifierRangeEnd = (1f - .0085f * flow).coerceAtLeast(.05f),
                    responseCurve = EasingFunction.Linear(thinning.mapIndexed { i, v -> ImmutableVec((1 shl i) / 64f, v / .85f) }),
                    responseTimeMillis = 25L, enabledToolTypes = setOf(InputToolType.STYLUS))
            }
            behaviors += BrushBehavior(
                source = BrushBehavior.Source.NORMALIZED_DIRECTION_Y, target = BrushBehavior.Target.SIZE_MULTIPLIER,
                sourceValueRangeStart = .45f, sourceValueRangeEnd = .65f,
                targetModifierRangeStart = 1f, targetModifierRangeEnd = 1.17f, responseTimeMillis = 25L)
        } else if (pressure != 0) {
            require(pressure <= 100)
            behaviors += BrushBehavior(
                source = BrushBehavior.Source.NORMALIZED_PRESSURE, target = BrushBehavior.Target.SIZE_MULTIPLIER,
                sourceValueRangeStart = 0f, sourceValueRangeEnd = 1f,
                targetModifierRangeStart = 1f - .75f * gamma, targetModifierRangeEnd = 1f + .75f * gamma)
        }
        val window = if (stability <= 50) stability * .4f else 20f + (stability - 50) * 1.6f
        val family = BrushFamily(tip = BrushTip(behaviors = behaviors),
            inputModel = BrushFamily.SlidingWindowModel(window.roundToLong().coerceAtLeast(1), 180))
        return Brush.createWithColorIntArgb(family = family, colorIntArgb = color, size = size, epsilon = .01f)
    }
}
