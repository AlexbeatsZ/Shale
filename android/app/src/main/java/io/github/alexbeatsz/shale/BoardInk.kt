package io.github.alexbeatsz.shale

import android.graphics.Matrix
import android.view.MotionEvent
import android.webkit.WebView
import android.widget.FrameLayout
import androidx.ink.authoring.InProgressStrokeId
import androidx.ink.authoring.InProgressStrokesFinishedListener
import androidx.ink.authoring.InProgressStrokesView
import androidx.ink.brush.Brush
import androidx.ink.strokes.Stroke
import androidx.input.motionprediction.MotionEventPredictor
import org.json.JSONObject
import kotlin.math.abs

/**
 * Mirror a physical stylus stream without taking input ownership from the WebView.
 * Only the top-level board can approve a DOWN (after DOM hit testing). Buffer the
 * first few events while that message is in flight. No bridge calls on MOVE.
 */
internal class BoardInk(private val web: WebView, parent: FrameLayout) {
    private val wet = InProgressStrokesView(web.context)
    private val predictor = MotionEventPredictor.newInstance(wet)
    private val pending = ArrayDeque<MotionEvent>()
    private var pointer = -1
    private var active: InProgressStrokeId? = null
    private var cachedBrush: Pair<BoardBrush, Brush>? = null
    private val tokens = mutableMapOf<Long, InProgressStrokeId>()
    private val finished = mutableSetOf<InProgressStrokeId>()

    init {
        // Same size, padding and origin as the WebView. This view never consumes touches.
        parent.addView(wet, FrameLayout.LayoutParams(-1, -1))
        wet.addFinishedStrokesListener(object : InProgressStrokesFinishedListener {
            override fun onStrokesFinished(strokes: Map<InProgressStrokeId, Stroke>) {
                for (id in strokes.keys) {
                    if (id in tokens.values) finished.add(id)
                    else wet.removeFinishedStrokes(setOf(id))
                }
            }
        })
        wet.post { if (wet.isAttachedToWindow) wet.eagerInit() }
    }

    fun observe(event: MotionEvent) {
        val action = event.actionMasked
        if (action == MotionEvent.ACTION_DOWN) {
            discardContact()
            if (event.getToolType(0) != MotionEvent.TOOL_TYPE_STYLUS) return
            pointer = event.getPointerId(0)
            web.requestUnbufferedDispatch(event)
            pending.add(MotionEvent.obtain(event))
            return
        }
        if (pointer == -1) return
        if (action == MotionEvent.ACTION_CANCEL || event.findPointerIndex(pointer) < 0) {
            discardContact()
            return
        }
        val up = action == MotionEvent.ACTION_UP ||
            (action == MotionEvent.ACTION_POINTER_UP && event.getPointerId(event.actionIndex) == pointer)
        val id = active
        if (id == null) {
            if (up || pending.size >= 64) discardContact()
            else if (action == MotionEvent.ACTION_MOVE) pending.add(MotionEvent.obtain(event))
        } else if (up) {
            predictor.record(event)
            wet.finishStroke(event, pointer, id)
            active = null
            pointer = -1
        } else if (action == MotionEvent.ACTION_MOVE) {
            predictor.record(event)
            val prediction = predictor.predict()
            try { wet.addToStroke(event, pointer, id, prediction) } finally { prediction?.recycle() }
        }
    }

    fun begin(spec: JSONObject): Boolean {
        val down = pending.firstOrNull() ?: return false
        // A delayed approval must never claim another contact or a toolbar tap.
        val token = spec.getLong("token")
        if (active != null || token in tokens || abs(down.x - spec.getDouble("x")) > 3 ||
            abs(down.y - spec.getDouble("y")) > 3 || !wet.isLaidOut) return false
        val key = BoardBrush(spec)
        val brush = cachedBrush?.takeIf { it.first == key }?.second ?: key.create().also { cachedBrush = key to it }
        predictor.record(down)
        val id = wet.startStroke(down, pointer, brush, Matrix(), Matrix())
        tokens[token] = id
        active = id
        pending.removeFirst().recycle()
        while (pending.isNotEmpty()) {
            val event = pending.removeFirst()
            try {
                predictor.record(event)
                wet.addToStroke(event, pointer, id, null)
            } finally { event.recycle() }
        }
        return true
    }

    fun end(token: Long, commit: Boolean) {
        val id = tokens[token] ?: return
        if (commit && active != id) {
            // WebView's drawing barrier prevents a blank frame between wet and dry.
            web.postVisualStateCallback(token, object : WebView.VisualStateCallback() {
                override fun onComplete(requestId: Long) = release(token, id)
            })
        } else release(token, id)
    }

    private fun release(token: Long, id: InProgressStrokeId) {
        if (tokens.remove(token) != id) return
        if (active == id) discardContact()
        if (finished.remove(id)) wet.removeFinishedStrokes(setOf(id))
    }

    private fun discardContact() {
        while (pending.isNotEmpty()) pending.removeFirst().recycle()
        active?.let { id ->
            tokens.values.remove(id)
            wet.cancelStroke(id)
        }
        active = null
        pointer = -1
    }

    fun reset() {
        discardContact()
        tokens.clear()
        if (finished.isNotEmpty()) wet.removeFinishedStrokes(finished.toSet())
        finished.clear()
    }

    fun close() {
        reset()
        (wet.parent as? FrameLayout)?.removeView(wet)
    }
}
