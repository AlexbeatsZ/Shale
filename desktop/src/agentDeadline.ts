// Foreground lessons can stream for much longer than ten minutes. Background
// requests still have a fixed budget even if a service keeps returning text.
export function agentDeadline(controller: AbortController, task: 'answer' | 'title' | 'memory') {
  const idle = task === 'answer';
  const duration = idle ? 600_000 : task === 'title' ? 30_000 : 120_000;
  const arm = () => setTimeout(() => controller.abort(new Error(idle
    ? '连续 10 分钟未收到模型输出或工具进展，已停止生成。'
    : '后台任务超时。')), duration).unref();
  let timer: ReturnType<typeof arm> | undefined = arm();
  return {
    progress() { if (idle && !controller.signal.aborted) timer?.refresh(); },
    async subscription<T>(send: () => Promise<T>): Promise<T> {
      if (!idle) return send();
      clearTimeout(timer);
      timer = undefined;
      try { return await send(); }
      finally { if (!controller.signal.aborted) timer = arm(); }
    },
    close() { clearTimeout(timer); },
  };
}
