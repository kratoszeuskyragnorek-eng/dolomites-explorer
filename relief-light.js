const vertexSource = `
  attribute vec2 a_position;
  varying vec2 v_position;

  void main() {
    v_position = vec2(a_position.x + 1.0, 1.0 - a_position.y) * 0.5;
    gl_Position = vec4(a_position, 0.0, 1.0);
  }
`;

const fragmentSource = `
  precision highp float;
  varying vec2 v_position;
  uniform vec4 u_sun;
  uniform float u_aspect;
  uniform float u_time;

  float hash(vec2 p) {
    p = fract(p * vec2(0.3183099, 0.3678794));
    p += dot(p, p.yx + 19.19);
    return fract(p.x * p.y);
  }

  float noise(vec2 p) {
    vec2 cell = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash(cell), hash(cell + vec2(1.0, 0.0)), f.x),
      mix(hash(cell + vec2(0.0, 1.0)), hash(cell + vec2(1.0, 1.0)), f.x),
      f.y
    );
  }

  float rotatingShaft(float angle, float center, float width, float strength, float speed, float phase) {
    float rotation = 0.043 * sin(u_time * speed + phase);
    float offset = abs(angle - center - rotation);
    return strength * (1.0 - smoothstep(width * 0.15, width, offset));
  }

  void main() {
    vec2 point = v_position * vec2(u_aspect, 1.0);
    vec2 ray = point - u_sun.xy;
    float distanceToSun = length(ray);
    float edge = max(0.0, distanceToSun - u_sun.z);
    float angle = atan(ray.y, -ray.x);
    float valley = smoothstep(-0.67, -0.32, angle) * (1.0 - smoothstep(0.55, 1.05, angle));

    // Each shaft turns a few degrees around the sun at its own rate.
    float transmission = rotatingShaft(angle, -0.46, 0.12, 0.53, 0.43, 0.0)
                       + rotatingShaft(angle, -0.24, 0.14, 0.69, 0.62, 1.8)
                       + rotatingShaft(angle, -0.03, 0.12, 0.48, 0.35, 3.3)
                       + rotatingShaft(angle,  0.16, 0.14, 0.74, 0.71, 0.9)
                       + rotatingShaft(angle,  0.39, 0.15, 0.57, 0.49, 2.5)
                       + rotatingShaft(angle,  0.61, 0.13, 0.67, 0.56, 4.6)
                       + rotatingShaft(angle,  0.83, 0.15, 0.46, 0.38, 5.2);

    // Accumulate drifting haze along the line from the source to the viewer's sample.
    float fog = 0.0;
    vec2 wind = vec2(-u_time * 0.075, u_time * 0.037);
    for (int sampleIndex = 0; sampleIndex < 4; sampleIndex++) {
      vec2 samplePoint = u_sun.xy + ray * (0.22 + float(sampleIndex) * 0.23);
      fog += noise(samplePoint * vec2(4.2, 5.9) + wind);
    }
    fog *= 0.25;

    float falloff = exp(-edge * 2.55) * (1.0 - smoothstep(0.66, 1.28, edge));
    float shafts = valley * transmission * (0.26 + fog * 0.58) * falloff;
    float halo = 0.16 * exp(-edge * 9.4);
    vec3 color = mix(vec3(1.0, 0.93, 0.79), vec3(1.0, 0.98, 0.92), smoothstep(0.08, 0.92, edge));
    // Screen blending adds this intensity to the panorama. A black pixel leaves it unchanged.
    gl_FragColor = vec4(color * u_sun.w * min(0.69, shafts + halo), 1.0);
  }
`;

function compile(gl, type, source) {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return shader;
  gl.deleteShader(shader);
  return null;
}

export function prepareReliefLight(canvas) {
  const gl = canvas.getContext('webgl', {
    alpha: false,
    antialias: false,
    depth: false,
    powerPreference: 'low-power'
  });
  if (!gl) return null;

  const vertex = compile(gl, gl.VERTEX_SHADER, vertexSource);
  const fragment = compile(gl, gl.FRAGMENT_SHADER, fragmentSource);
  const program = gl.createProgram();
  if (!vertex || !fragment || !program) return null;
  gl.attachShader(program, vertex);
  gl.attachShader(program, fragment);
  gl.linkProgram(program);
  gl.deleteShader(vertex);
  gl.deleteShader(fragment);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;

  const vertices = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, vertices);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const position = gl.getAttribLocation(program, 'a_position');
  gl.enableVertexAttribArray(position);
  gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
  gl.useProgram(program);

  const aspectUniform = gl.getUniformLocation(program, 'u_aspect');
  const sunUniform = gl.getUniformLocation(program, 'u_sun');
  const timeUniform = gl.getUniformLocation(program, 'u_time');
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  let source;
  let frame = 0;
  let lastDraw = -Infinity;
  const startTime = performance.now();

  function requestDraw() {
    if (source && !reducedMotion.matches && !frame) {
      frame = requestAnimationFrame(draw);
    }
  }

  function draw(time) {
    frame = 0;
    if (!source || reducedMotion.matches || gl.isContextLost()) return;
    if (time - lastDraw >= 32) {
      const {top, bottom} = canvas.getBoundingClientRect();
      if (bottom <= 0 || top >= window.innerHeight) return;
      const {width, height, x, y, radius, strength} = source;
      const renderScale = Math.min(1, 1200 / width);
      const bufferWidth = Math.round(width * renderScale);
      const bufferHeight = Math.round(height * renderScale);
      if (canvas.width !== bufferWidth || canvas.height !== bufferHeight) {
        canvas.width = bufferWidth;
        canvas.height = bufferHeight;
        gl.viewport(0, 0, bufferWidth, bufferHeight);
      }
      gl.uniform1f(aspectUniform, width / height);
      gl.uniform4f(sunUniform, x / height, y / height, radius / height, strength);
      gl.uniform1f(timeUniform, (time - startTime) / 1000);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      lastDraw = time;
    }
    requestDraw();
  }

  return sample => {
    source = sample.strength > 0.004 && sample.width && sample.height ? sample : null;
    canvas.classList.toggle('is-lit', Boolean(source));
    requestDraw();
  };
}
