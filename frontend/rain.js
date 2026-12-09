const tvBrowser = /Tizen|SMART-TV|(?:Chrome|Chromium)\/56\./i.test(navigator.userAgent);
const staticSky = new URLSearchParams(location.search).get("motion") === "off";

// The sky underneath the transparent canvas also works on displays without WebGL.
function showWeatherSky(target, weather, sun, wind, previous) {
  const lighting = skyLighting(weather, sun);
  target.style.backgroundImage = lighting.background;
  if (staticSky) return null;
  if (previous && previous.palette === weather.palette) {
    previous.setLighting(lighting, wind);
    return previous;
  }
  if (previous) previous.dispose();
  if (!Number.isFinite(weather.cloudDensity) && !weather.rain) return null;
  try {
    return new Rain(target, weather, lighting, wind);
  } catch (error) {
    console.warn("Weather animation unavailable", error);
    return null;
  }
}

// Each particle has a stable depth, size and fall rate. Positions are evaluated
// from elapsed seconds on the GPU so a slow TV and a fast monitor see the same motion.
const fallVertex = `
  uniform float seconds, wind, windTravel, height, aspect;
  attribute vec4 variation;
  varying float angle, tilt, opacity;
  void main() {
    float depth = mix(16.0, 170.0, position.z);
    float span = depth * 1.155;
    float phase = variation.x * 6.2832;
    float size = mix(0.13, 0.38, variation.y);
    float speed = mix(40.0, 64.0, variation.z);
    float windFactor = 0.45;
    float sway = 0.0;
    angle = 0.0;
    tilt = 1.0;
    #ifdef SNOW
      speed = mix(1.7, 5.2, variation.z);
      float flutter = seconds * mix(0.7, 1.9, variation.w) + phase;
      windFactor = 1.4;
      sway = (sin(flutter) + 0.45 * sin(flutter * 0.63 + phase)) * mix(0.45, 1.7, variation.y);
      // A shared slow gust carries flakes together; local flutter is independent.
      sway += wind * 0.55 * sin(seconds * 0.32 + position.y);
      angle = phase + seconds * (variation.w - 0.5) + 0.6 * sin(flutter);
      tilt = 0.72 + 0.28 * cos(flutter);
      size *= 1.65;
    #elif defined(PELLET)
      speed = mix(12.0, 25.0, variation.z);
    #else
      size *= 2.8;
      angle = -atan(wind * windFactor / speed);
    #endif
    vec2 bounds = span * vec2(aspect, 1.0);
    // Wrap outside the clip rectangle, including the edges of near sprites.
    vec2 travel = vec2(windTravel * windFactor + sway, -seconds * speed);
    vec2 xy = fract(position.xy + travel / (1.2 * bounds)) * 2.4 - 1.2;
    gl_Position = vec4(xy, 0.0, 1.0);
    gl_PointSize = clamp(size * height / span, 1.1, 21.0);
    opacity = mix(0.42, 0.92, 1.0 - position.z) * mix(0.68, 1.0, variation.y);
  }
`;

const fallFragment = `
  uniform vec3 tint;
  uniform sampler2D flake;
  varying float angle, tilt, opacity;
  void main() {
    vec2 p = gl_PointCoord - 0.5;
    float s = sin(angle), c = cos(angle);
    p = mat2(c, -s, s, c) * p;
    #ifdef SNOW
      p.x /= tilt;
      if (max(abs(p.x), abs(p.y)) > 0.5) discard;
      float alpha = texture2D(flake, p + 0.5).a;
    #elif defined(PELLET)
      float alpha = 1.0 - smoothstep(0.19, 0.49, length(p));
    #else
      float alpha = (1.0 - smoothstep(0.1, 0.5, length(p * vec2(5.0, 1.0)))) * 0.73;
    #endif
    gl_FragColor = vec4(tint, alpha * opacity);
  }
`;

class Rain {
  constructor(target, weather, lighting, wind) {
    this.target = target;
    this.palette = weather.palette;
    const legacy = /(?:Chrome|Chromium)\/56\./.test(navigator.userAgent);
    const Renderer = legacy ? THREE.WebGL1Renderer : THREE.WebGLRenderer;
    this.renderer = new Renderer({alpha: true});
    this.renderer.setClearColor(0, 0);
    this.scene = new THREE.Scene();
    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
    this.camera.position.z = 2;
    this.loader = new THREE.TextureLoader();
    this.cloudDirection = 1;
    this.clouds = [];
    this.makeClouds(weather);
    this.precipitation = weather.drops.map(drop => this.makeParticles(drop, weather.rain / weather.drops.length));
    this.setLighting(lighting, wind);
    this.updateSize = this.updateSize.bind(this);
    this.updateSize();
    target.appendChild(this.renderer.domElement);
    window.addEventListener("resize", this.updateSize);
    this.started = performance.now();
    this.windTravel = 0;
    this.lastFrame = this.started;
    this.nextDraw = this.started;
    this.drawInterval = 1000 / (this.precipitation.length ? 24 : 15);
    this.animate = this.animate.bind(this);
    this.animate(this.started);
  }

  makeClouds(weather) {
    const clear = weather.palette === skies.clear;
    this.cloudMap = this.loader.load("public/cloud_white.png");
    this.cloudMaterial = new THREE.SpriteMaterial({
      map: this.cloudMap, transparent: true, depthTest: false, depthWrite: false,
      opacity: weather.palette.icon === "FOG" ? 0.18 : 0.44,
    });
    const count = Math.ceil((tvBrowser && !clear ? 180000 : 410000) / weather.cloudDensity);
    for (let i = 0; i < count; i++) {
      const cloud = new THREE.Sprite(this.cloudMaterial);
      cloud.userData.start = (i + Math.random()) / count;
      const layer = Math.random();
      cloud.userData.layer = layer;
      cloud.position.y = clear ? 0.03 + layer * 0.78 : -0.55 + layer * 1.8;
      // The square texture already contains a wide cloud silhouette.
      const size = clear ? 0.62 + layer * 0.54 : 0.65 + layer * 1.2;
      cloud.scale.set(size, size, 1);
      this.scene.add(cloud);
      this.clouds.push(cloud);
    }
  }

  makeParticles(drop, count) {
    const geometry = new THREE.BufferGeometry();
    const positions = new Float32Array(count * 3);
    const variations = new Float32Array(count * 4);
    for (let i = 0; i < positions.length; i++) positions[i] = Math.random();
    for (let i = 0; i < variations.length; i++) variations[i] = Math.random();
    geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute("variation", new THREE.BufferAttribute(variations, 4));
    const material = new THREE.ShaderMaterial({
      defines: drop === "snowflake" ? {SNOW: 1} : drop === "particle" ? {PELLET: 1} : {},
      uniforms: {
        seconds: {value: 0}, wind: {value: 0}, windTravel: {value: 0}, height: {value: 1}, aspect: {value: 1},
        tint: {value: new THREE.Color()}, flake: {value: drop === "snowflake" ? this.loader.load("public/snowflake.png") : null},
      },
      vertexShader: fallVertex, fragmentShader: fallFragment,
      transparent: true, depthTest: false, depthWrite: false,
    });
    const points = new THREE.Points(geometry, material);
    points.renderOrder = 1;
    points.frustumCulled = false;
    this.scene.add(points);
    return points;
  }

  setLighting(lighting, wind) {
    this.wind = Math.min(12, Math.max(-12, wind));
    // Keep the existing direction through calm or nearly head-on winds.
    if (Math.abs(this.wind) > 0.25) this.cloudDirection = Math.sign(this.wind);
    this.cloudSpeed = this.cloudDirection * (0.010 + 0.00375 * Math.abs(this.wind));
    this.cloudMaterial.color.set(lighting.cloud);
    this.precipitation.forEach(points => {
      points.material.uniforms.tint.value.set(lighting.precipitation);
      points.material.uniforms.wind.value = this.wind;
    });
  }

  updateSize() {
    const width = Math.max(1, this.target.clientWidth);
    const height = Math.max(1, this.target.clientHeight);
    this.aspect = width / height;
    if (this.palette === skies.clear) this.target.style.setProperty("--solar-halo", (height * 0.34) + "px");
    this.camera.left = -this.aspect;
    this.camera.right = this.aspect;
    this.camera.updateProjectionMatrix();
    // Keep typography and charts at native resolution. Only the sky is upscaled.
    const scale = tvBrowser ? Math.min(1, 768 / width, 432 / height) : 1;
    const bufferWidth = Math.max(1, Math.round(width * scale));
    const bufferHeight = Math.max(1, Math.round(height * scale));
    this.renderer.setSize(bufferWidth, bufferHeight, false);
    this.precipitation.forEach(points => {
      points.material.uniforms.aspect.value = this.aspect;
      points.material.uniforms.height.value = bufferHeight;
      const density = Math.min(1, Math.max(0.06, bufferWidth * bufferHeight / 1800000));
      points.geometry.setDrawRange(0, Math.ceil(points.geometry.attributes.position.count * density));
    });
  }

  animate(now) {
    this.frame = requestAnimationFrame(this.animate);
    // Leave time for the clock, charts and input on the TV's compositor.
    // A deadline (rather than a fixed step) preserves real-time drift on missed frames.
    if (tvBrowser) {
      if (now < this.nextDraw) return;
      const overdue = (now - this.nextDraw) % this.drawInterval;
      this.nextDraw = now + this.drawInterval - overdue;
    }
    const seconds = (now - this.started) / 1000;
    const dt = (now - this.lastFrame) / 1000;
    this.windTravel += dt * this.wind;
    this.clouds.forEach(cloud => {
      const span = 2 * this.aspect + cloud.scale.x;
      // Keep travel continuous when a fresh wind reading arrives.
      const travel = dt * this.cloudSpeed * (0.4 + cloud.userData.layer);
      cloud.userData.start += travel / span;
      cloud.userData.start -= Math.floor(cloud.userData.start);
      cloud.position.x = (cloud.userData.start - 0.5) * span;
    });
    this.lastFrame = now;
    this.precipitation.forEach(points => {
      points.material.uniforms.seconds.value = seconds;
      points.material.uniforms.windTravel.value = this.windTravel;
    });
    this.renderer.render(this.scene, this.camera);
  }

  dispose() {
    cancelAnimationFrame(this.frame);
    window.removeEventListener("resize", this.updateSize);
    this.precipitation.forEach(points => {
      const texture = points.material.uniforms.flake.value;
      if (texture) texture.dispose();
      points.geometry.dispose();
      points.material.dispose();
    });
    this.cloudMap.dispose();
    this.cloudMaterial.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
  }
}
