package io.github.alexbeatsz.shale

import android.annotation.SuppressLint
import androidx.ink.brush.Brush
import androidx.ink.brush.BrushBehavior
import androidx.ink.brush.BrushFamily
import androidx.ink.brush.BrushTip
import androidx.ink.brush.ExperimentalInkCustomBrushApi
import androidx.ink.brush.InputToolType
import androidx.ink.brush.StockBrushes
import org.json.JSONObject

/** Mojian BrushProfiles / fountain-v2, expressed in document units via motionEventToWorldTransform. */
internal data class BoardBrush(val size: Float, val color: Int, val fountain: Boolean,
    val pressure: Int, val flow: Int, val stability: Int) {
    constructor(spec: JSONObject) : this(spec.getDouble("size").toFloat(), spec.getInt("color"),
        spec.getString("preset") == "notein", spec.getInt("pressure"), spec.getInt("flow"), spec.getInt("stability"))

    @SuppressLint("RestrictedApi")
    @OptIn(ExperimentalInkCustomBrushApi::class)
    fun create(): Brush {
        require(size in .01f..1024f && pressure in 0..400 && flow in 0..200 && stability in 0..100)
        if (fountain) return BrushProfiles.create(size, pressure / 100f, flow / 100f, color, stability)
        val behaviors = mutableListOf(StockBrushes.predictionFadeOutBehavior)
        val gamma = pressure / 100f
        if (pressure != 0) {
            require(pressure <= 100)
            behaviors += BrushBehavior(
                source = BrushBehavior.Source.NORMALIZED_PRESSURE, target = BrushBehavior.Target.SIZE_MULTIPLIER,
                sourceValueRangeStart = 0f, sourceValueRangeEnd = 1f,
                targetModifierRangeStart = 1f - .75f * gamma, targetModifierRangeEnd = 1f + .75f * gamma,
                enabledToolTypes = setOf(InputToolType.STYLUS))
        }
        val family = BrushFamily(tip = BrushTip(behaviors = behaviors),
            inputModel = BrushProfiles.stabilityModel(stability))
        return Brush.createWithColorIntArgb(family = family, colorIntArgb = color, size = size, epsilon = .01f)
    }
}
