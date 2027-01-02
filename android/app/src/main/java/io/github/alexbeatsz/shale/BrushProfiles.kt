package io.github.alexbeatsz.shale

import android.annotation.SuppressLint
import android.graphics.Color
import androidx.ink.brush.Brush
import androidx.ink.brush.BrushBehavior
import androidx.ink.brush.BrushFamily
import androidx.ink.brush.BrushTip
import androidx.ink.brush.EasingFunction
import androidx.ink.brush.ExperimentalInkCustomBrushApi
import androidx.ink.brush.InputToolType
import androidx.ink.brush.StockBrushes
import androidx.ink.geometry.ImmutableVec

// AndroidX Ink 1.0.0 exposes its custom-brush graph as an experimental API while also marking the
// constructors library-group-only for lint. This lab deliberately pins that exact version and
// contains the dependency-sensitive behavior in this one object.
@SuppressLint("RestrictedApi")
@OptIn(ExperimentalInkCustomBrushApi::class)
// Extracted from Mojian BrushProfiles.kt (fountain-v2 only).
internal object BrushProfiles {
    private val slidingInputModel by lazy { BrushFamily.SlidingWindowModel() }
    /** AndroidX Ink requires two finite, distinct target-modifier values. */
    internal fun isEffectiveModifierRange(start: Float, end: Float): Boolean =
        start.isFinite() && end.isFinite() && kotlin.math.abs(start - end) > 1e-4f

    /** Stored `brushProfile` of strokes authored with [create]. */
    const val FOUNTAIN_V2 = "fountain-v2"
    private const val FOUNTAIN_V2_FAMILY_PREFIX = "inklab-fountain-v4-"
    /**
     * Width at full pressure and rest, relative to the nominal tool width. Calibrated against Notein
     * 2.1.48 (size 0.5 drew ≈0.71 mm at p=1), so the same number gives the same stroke weight.
     */
    internal val FULL_PRESSURE_WIDTH = FountainV2Contract.fullPressureWidth
    /** On-glass speed (cm/s) at which speed thinning reaches its cap. */
    internal val SPEED_CAP_CM_PER_SECOND = FountainV2Contract.speedCap
    /** Thinning at [SPEED_CAP_CM_PER_SECOND] with 100% ink flow. */
    internal val SPEED_THINNING_CAP = FountainV2Contract.thinningCap
    /** Measured Notein thinning g(v) at 100% ink flow, v in cm/s: width × (1 − s·g(v)). */
    private val speedThinning = FountainV2Contract.speedCurve.drop(1).dropLast(1)

    internal data class FountainV2Spec(
        /** Interior points of the pressure response (x = pressure, y = p^γ); (0,0),(1,1) implied. */
        val pressureCurve: List<Pair<Float, Float>>,
        val pressureMultiplierEnd: Float,
        /** Interior points of g(v)/cap over v/[SPEED_CAP_CM_PER_SECOND]; (0,0),(1,1) implied. */
        val speedCurve: List<Pair<Float, Float>>,
        /** Size multiplier at the speed cap; null when ink flow is 0% (behavior omitted). */
        val speedMultiplierEnd: Float?,
    )

    /**
     * Notein-calibrated fountain response, `width = w · 1.4 · p^γ · (1 − s·g(v)) · dir`, with
     * γ = pressure% / 100 and s = ink-flow% / 100. See docs/design/handwriting-engine.md
     * (2026-11-07). There is deliberately no distance-based start/end taper and no pressure damping:
     * teardrop heads and hairline tails come from the hand's own pressure and speed.
     */
    internal fun fountainV2Spec(pressureCorrect: Float, speedCorrect: Float): FountainV2Spec {
        val gamma = pressureCorrect.coerceIn(0f, 4f)
        val pressureCurve =
            if (gamma < 1e-3f) {
                // p^0 = 1: a discontinuity at x = 0 keeps the width constant for any contact.
                listOf(0f to 1f)
            } else {
                (1 until FountainV2Contract.pressureSegments).map { i -> val x = i.toFloat() / FountainV2Contract.pressureSegments; x to Math.pow(x.toDouble(), gamma.toDouble()).toFloat() }
            }
        val speedCurve = speedThinning.map { (v, g) -> v / SPEED_CAP_CM_PER_SECOND to g / SPEED_THINNING_CAP }
        val s = speedCorrect.coerceIn(0f, 2f)
        val speedEnd = (1f - SPEED_THINNING_CAP * s).coerceAtLeast(0.05f)
        return FountainV2Spec(
            pressureCurve = pressureCurve,
            pressureMultiplierEnd = FULL_PRESSURE_WIDTH,
            speedCurve = speedCurve,
            speedMultiplierEnd = speedEnd.takeIf { isEffectiveModifierRange(1f, it) },
        )
    }

    /**
     * Notein `稳定性` → input smoothing window, measured 2026-11-07 (0/25/50/75/100% ≈
     * 6/13/19/59/94 ms including sampling): 0-50% spans 0-20 ms (50% = AndroidX default), 50-100%
     * spans 20-100 ms. Larger windows round corners and delay width changes.
     */
    internal fun stabilityWindowMillis(stabilityPercent: Int): Long {
        val p = stabilityPercent.coerceIn(0, 100)
        val window = if (p <= 50) FountainV2Contract.stabilityMiddle * p / 50f else
            FountainV2Contract.stabilityMiddle + (FountainV2Contract.stabilityMaximum - FountainV2Contract.stabilityMiddle) * (p - 50) / 50f
        return Math.round(window).toLong().coerceAtLeast(1L)
    }

    private val stabilityModels = object : LinkedHashMap<Pair<Long, Int>, BrushFamily.SlidingWindowModel>(64, .75f, true) {
        override fun removeEldestEntry(eldest: MutableMap.MutableEntry<Pair<Long, Int>, BrushFamily.SlidingWindowModel>?) = size > 64
    }

    internal fun stabilityModel(stabilityPercent: Int, overrideMillis: Int = 0, rate: Int = UPSAMPLING_HZ): BrushFamily.InputModel {
        val window = if (overrideMillis > 0) overrideMillis.toLong() else stabilityWindowMillis(stabilityPercent)
        if (window == 20L && rate == UPSAMPLING_HZ) return slidingInputModel
        return synchronized(stabilityModels) {
            stabilityModels.getOrPut(window to rate) { BrushFamily.SlidingWindowModel(window, rate) }
        }
    }

    private val UPSAMPLING_HZ = FountainV2Contract.upsamplingHz

    /** Authoring brush: the Notein-calibrated fountain, stored as [FOUNTAIN_V2]. */
    fun create(
        sizePx: Float,
        pressureCorrect: Float = 2f,
        speedCorrect: Float = 1f,
        colorArgb: Int = Color.rgb(16, 19, 23),
        stabilityPercent: Int = 50,
    ): Brush {
        val spec = fountainV2Spec(pressureCorrect, speedCorrect)
        val behaviors =
            listOfNotNull(
                StockBrushes.predictionFadeOutBehavior,
                BrushBehavior(
                    source = BrushBehavior.Source.NORMALIZED_PRESSURE,
                    target = BrushBehavior.Target.SIZE_MULTIPLIER,
                    sourceValueRangeStart = 0f,
                    sourceValueRangeEnd = 1f,
                    targetModifierRangeStart = 0f,
                    targetModifierRangeEnd = spec.pressureMultiplierEnd,
                    sourceOutOfRangeBehavior = BrushBehavior.OutOfRange.CLAMP,
                    responseCurve = EasingFunction.Linear(spec.pressureCurve.map { (x, y) -> ImmutableVec(x, y) }),
                    enabledToolTypes = setOf(InputToolType.STYLUS),
                ),
                spec.speedMultiplierEnd?.let { end ->
                    BrushBehavior(
                        source = BrushBehavior.Source.INPUT_SPEED_IN_CENTIMETERS_PER_SECOND,
                        target = BrushBehavior.Target.SIZE_MULTIPLIER,
                        sourceValueRangeStart = 0f,
                        sourceValueRangeEnd = SPEED_CAP_CM_PER_SECOND,
                        targetModifierRangeStart = 1f,
                        targetModifierRangeEnd = end,
                        sourceOutOfRangeBehavior = BrushBehavior.OutOfRange.CLAMP,
                        responseCurve = EasingFunction.Linear(spec.speedCurve.map { (x, y) -> ImmutableVec(x, y) }),
                        // Notein's speed response settles ≈50 ms after a step, beyond the input window.
                        responseTimeMillis = FountainV2Contract.responseMilliseconds,
                        enabledToolTypes = setOf(InputToolType.STYLUS),
                    )
                },
                // Downward strokes ≈+9-17% (stock pressure-pen direction response, measured in Notein).
                BrushBehavior(
                    source = BrushBehavior.Source.NORMALIZED_DIRECTION_Y,
                    target = BrushBehavior.Target.SIZE_MULTIPLIER,
                    sourceValueRangeStart = FountainV2Contract.directionMinimum,
                    sourceValueRangeEnd = FountainV2Contract.directionMaximum,
                    targetModifierRangeStart = 1f,
                    targetModifierRangeEnd = 1f + FountainV2Contract.directionAmount,
                    sourceOutOfRangeBehavior = BrushBehavior.OutOfRange.CLAMP,
                    responseTimeMillis = FountainV2Contract.responseMilliseconds,
                ),
            )
        val family =
            BrushFamily(
                tip = BrushTip(behaviors = behaviors),
                clientBrushFamilyId = "${FOUNTAIN_V2_FAMILY_PREFIX}p$pressureCorrect-s$speedCorrect-t$stabilityPercent",
                inputModel = stabilityModel(stabilityPercent),
            )
        return Brush.createWithColorIntArgb(family = family, colorIntArgb = colorArgb, size = sizePx, epsilon = 0.01f)
    }
}
