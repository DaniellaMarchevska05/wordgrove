// A display-only tap. Neither source is connected to the audio destination.
export type CallActivity = (input: number, output: number) => void;
export function createCallAudioMeter(
  gates: () => { input: boolean; output: boolean },
  paint: CallActivity,
) {
  let context: AudioContext | null = null;
  let frame = 0,
    closed = false;
  type Tap = {
    source: MediaStreamAudioSourceNode;
    analyser: AnalyserNode;
    samples: Float32Array<ArrayBuffer>;
    stream: MediaStream;
  };
  let input: Tap | null = null,
    output: Tap | null = null;
  let inputLevel = 0,
    outputLevel = 0,
    last = 0;
  const disconnect = (tap: Tap | null) => {
    try {
      tap?.source.disconnect();
      tap?.analyser.disconnect();
    } catch {
      /* Meter failure cannot end a call. */
    }
  };
  const close = () => {
    if (closed) return;
    closed = true;
    cancelAnimationFrame(frame);
    disconnect(input);
    disconnect(output);
    input = output = null;
    paint(0, 0);
    if (context && context.state !== "closed")
      void context.close().catch(() => {});
  };
  const energy = (tap: Tap | null) => {
    if (
      !tap ||
      context?.state !== "running" ||
      !tap.stream
        .getAudioTracks()
        .some((t) => t.enabled && t.readyState === "live")
    )
      return 0;
    tap.analyser.getFloatTimeDomainData(tap.samples);
    let sum = 0;
    for (const value of tap.samples) sum += value * value;
    // Fixed noise floor and capped gain: silence remains still, loud input bounded.
    return Math.min(
      1,
      Math.max(0, (Math.sqrt(sum / tap.samples.length) - 0.008) * 10),
    );
  };
  const tick = (now: number) => {
    if (closed) return;
    try {
      const enabled = gates();
      const dt = Math.min(50, last ? now - last : 16);
      last = now;
      const smooth = (previous: number, next: number) =>
        previous +
        (next - previous) * (1 - Math.exp(-dt / (next > previous ? 60 : 160)));
      inputLevel = enabled.input ? smooth(inputLevel, energy(input)) : 0;
      outputLevel = enabled.output ? smooth(outputLevel, energy(output)) : 0;
      paint(inputLevel, outputLevel);
      frame = requestAnimationFrame(tick);
    } catch {
      close();
    }
  };
  try {
    context = new AudioContext();
    // Invoked from Start's user gesture. Late completion never attaches a new graph.
    void context.resume().catch(close);
    frame = requestAnimationFrame(tick);
  } catch {
    close();
  }
  const attach = (stream: MediaStream, kind: "input" | "output") => {
    if (closed || !context) return;
    try {
      const source = context.createMediaStreamSource(stream);
      const analyser = context.createAnalyser();
      analyser.fftSize = 256;
      const tap = {
        source,
        analyser,
        stream,
        samples: new Float32Array(analyser.fftSize),
      };
      source.connect(analyser);
      if (kind === "input") {
        disconnect(input);
        input = tap;
      } else {
        disconnect(output);
        output = tap;
      }
    } catch {
      close();
    }
  };
  return {
    mic: (stream: MediaStream) => attach(stream, "input"),
    remote: (stream: MediaStream) => attach(stream, "output"),
    close,
  };
}
