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
import java.util.function.Consumer

/**
 * Mirror a physical stylus stream without taking input ownership from the WebView.
 * Only the top-level board can approve a DOWN (after DOM hit testing). Buffer the
 * first few events while that message is in flight. No bridge calls on MOVE.
 */
internal class BoardInk(private val web: WebView, parent: FrameLayout) {
    private val wet = InProgressStrokesView(web.context)
    private val encoder = java.util.concurrent.Executors.newSingleThreadExecutor()
    private val predictor = MotionEventPredictor.newInstance(wet)
    private var pending = ArrayDeque<MotionEvent>()
    // A fast stroke can finish and the next DOWN can arrive before WebView
    // approves the first one. Keep completed contacts separate, briefly.
    private val recent = ArrayDeque<ArrayDeque<MotionEvent>>()
    private var pointer = -1
    private var active: InProgressStrokeId? = null
    private var cachedBrush: Pair<BoardBrush, Brush>? = null
    private val tokens = mutableMapOf<Long, InProgressStrokeId>()
    private val completions = mutableMapOf<InProgressStrokeId, (Stroke?) -> Unit>()
    private val finished = mutableSetOf<InProgressStrokeId>()

    init {
        // Same size, padding and origin as the WebView. This view never consumes touches.
        // Do not keep a cohort open across a rapid sequence of separate contacts.
        wet.handoffDebounceTimeMs = 0
        parent.addView(wet, FrameLayout.LayoutParams(-1, -1))
        wet.addFinishedStrokesListener(object : InProgressStrokesFinishedListener {
            override fun onStrokesFinished(strokes: Map<InProgressStrokeId, Stroke>) {
                for ((id, stroke) in strokes) {
                    completions.remove(id)?.invoke(stroke)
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
            if (pending.lastOrNull()?.actionMasked == MotionEvent.ACTION_UP) {
                recent.addLast(pending)
                pending = ArrayDeque()
                while (recent.size > 3) recent.removeFirst().forEach { it.recycle() }
            }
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
            if (pending.size >= 128) discardContact()
            else if (up || action == MotionEvent.ACTION_MOVE) pending.add(MotionEvent.obtain(event))
        } else if (up) {
            predictor.record(event)
            wet.finishStroke(event, pointer, id)
            wet.requestHandoff()
            active = null
            pointer = -1
        } else if (action == MotionEvent.ACTION_MOVE) {
            predictor.record(event)
            val prediction = predictor.predict()
            try { wet.addToStroke(event, pointer, id, prediction) } finally { prediction?.recycle() }
        }
    }

    // Resolve the original request with the finished geometry. No per-sample bridge
    // traffic and no synchronous wait on the UI thread during handoff.
    fun begin(spec: JSONObject, reply: Consumer<Any>): Boolean {
        val token = spec.getLong("token")
        if (active != null || token in tokens || !wet.isLaidOut) return false
        val x = spec.getDouble("x")
        val y = spec.getDouble("y")
        fun matches(batch: ArrayDeque<MotionEvent>): Boolean {
            val down = batch.firstOrNull() ?: return false
            return abs(down.x - x) <= 3 && abs(down.y - y) <= 3
        }
        val now = android.os.SystemClock.uptimeMillis()
        while (recent.isNotEmpty() && now - recent.first().last().eventTime > 250) {
            recent.removeFirst().forEach { it.recycle() }
        }
        val batch = if (matches(pending)) pending else recent.firstOrNull(::matches) ?: return false
        val down = batch.first()
        val contact = down.getPointerId(0)
        val scale = spec.getDouble("scale")
        require(scale > 0 && scale.isFinite())
        val originX = spec.optDouble("originX", x)
        val originY = spec.optDouble("originY", y)
        val toWorld = Matrix().apply {
            postTranslate(-originX.toFloat(), -originY.toFloat())
            postScale((1.0 / scale).toFloat(), (1.0 / scale).toFloat())
        }
        val key = BoardBrush(spec)
        val brush = cachedBrush?.takeIf { it.first == key }?.second ?: key.create().also { cachedBrush = key to it }
        if (batch !== pending) recent.remove(batch)
        predictor.record(down)
        val id = wet.startStroke(down, contact, brush, toWorld, Matrix())
        tokens[token] = id
        completions[id] = { stroke ->
            if (stroke == null) reply.accept(false)
            else encoder.execute {
                val result = runCatching { encodeOutline(stroke) }.getOrNull()
                web.post { reply.accept(result ?: "") }
            }
        }
        active = id
        batch.removeFirst().recycle()
        while (batch.isNotEmpty()) {
            val event = batch.removeFirst()
            try {
                predictor.record(event)
                if (event.actionMasked == MotionEvent.ACTION_MOVE) wet.addToStroke(event, contact, id, null)
                else {
                    wet.finishStroke(event, contact, id)
                    wet.requestHandoff()
                    active = null
                    if (batch === pending) pointer = -1
                }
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
        completions.remove(id)?.invoke(null)
        if (active == id) discardContact()
        if (finished.remove(id)) wet.removeFinishedStrokes(setOf(id))
    }

    private fun discardContact() {
        while (pending.isNotEmpty()) pending.removeFirst().recycle()
        active?.let { id ->
            tokens.values.remove(id)
            completions.remove(id)?.invoke(null)
            wet.cancelStroke(id)
        }
        active = null
        pointer = -1
    }

    fun reset() {
        discardContact()
        while (recent.isNotEmpty()) recent.removeFirst().forEach { it.recycle() }
        tokens.clear()
        completions.values.forEach { it(null) }
        completions.clear()
        if (finished.isNotEmpty()) wet.removeFinishedStrokes(finished.toSet())
        finished.clear()
    }

    fun close() {
        reset()
        encoder.shutdown()
        (wet.parent as? FrameLayout)?.removeView(wet)
    }
}
