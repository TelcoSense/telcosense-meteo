class Rain {
  constructor({
    target,
    resources: { cloud, drop },
    rainCount,
    skyColor,
    cloudDensity,
  }) {
    this.target = target;
    this.size = {
      width: target.clientWidth,
      height: target.clientHeight,
    };
    this.resources = { cloud, drop };
    this.color = {
      fog: skyColor,
      drop: 0xffeeee,
      ambientLight: 0xffffff,
      directionalLight: 0xffeedd,
    };
    this.cloudParticles = [];
    this.rainCount = rainCount;


    this.cloudDensity = cloudDensity;
    this.init();
  }

  init() {
    this.initScene();
    this.initCamera();
    this.initRenderer();
    this.initLoader();
    this.initAmbientLight();
    this.initDirectionalLight();
    this.initRain();
    this.initCloud();
    this.appendDom();
    this.animate();

    // adapt the Three.js renderer and camera based on the window dims
    this.updateSize = this.updateSize.bind(this);
    window.addEventListener("resize", this.updateSize, false);
  }

  updateSize() {
    const width = window.innerWidth;
    const height = window.innerHeight;
    this.renderer.setSize(width, height);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  initScene() {
    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(this.color.fog, 0.0005);
  }

  initCamera() {
    const {
      size: { width, height },
    } = this;

    this.camera = new THREE.PerspectiveCamera(60, width / height, 1, 1000);
    this.camera.position.z = 200;
    this.camera.position.y = 50;
    this.camera.rotation.x = 0.6;
    this.camera.rotation.y = 0;
    this.camera.rotation.z = 0;
  }

  initLoader() {
    this.loader = new THREE.TextureLoader();
  }

  initAmbientLight() {
    this.ambientLight = new THREE.AmbientLight(this.color.ambientLight);
    this.scene.add(this.ambientLight);
  }

  initDirectionalLight() {
    this.directionalLight = new THREE.DirectionalLight(
      this.color.directionalLight
    );
    this.directionalLight.position.set(0, 0, 1);
    this.scene.add(this.directionalLight);
  }

  initRain() {
    const rainMaterial = this.getRainMaterial();
    const rainGeometry = this.getRainGeometry();

    this.rain = new THREE.Points(rainGeometry, rainMaterial);
    this.rainGeometry = rainGeometry;
    this.scene.add(this.rain);
  }

  getRainGeometry() {
    const rainGeometry = new THREE.Geometry();

    for (let i = 0, len = this.rainCount; i < len; i++) {
      const randomX = Math.random() * 500 - 250;
      const randomY = Math.random() * 500 - 250;
      const randomZ = Math.random() * 1000 - 500;
      const rainDrop = new THREE.Vector3(randomX, randomY, randomZ);
      rainDrop.originalX = randomX;
      rainDrop.originalZ = randomZ;
      rainDrop.velocity = 0;

      rainGeometry.vertices.push(rainDrop);
    }

    return rainGeometry;
  }

  getRainMaterial() {
    const {
      resources: { drop },
      color,
    } = this;

    return new THREE.PointsMaterial({
      color: color.drop,
      size: 1.25,
      map: this.loader.load(drop),
      depthTest: false,
      blending: THREE.AdditiveBlending,
      opacity: 1,
      transparent: true,
    });
  }

  initCloud() {
    const {
      size: { width, height },
      resources: { cloud },
    } = this;
    const cloudLength = Math.floor((width * height) / this.cloudDensity);
    const cloudGeometry = new THREE.PlaneBufferGeometry(400, 400);
    const cloudMaterial = new THREE.MeshLambertMaterial({
      map: this.loader.load(cloud),
      transparent: true,
    });

    this.cloudGeometry = cloudGeometry;
    this.cloudMaterial = cloudMaterial;
    for (let i = 0; i < cloudLength; i++) {
      const cloud = new THREE.Mesh(cloudGeometry, cloudMaterial);

      cloud.position.set(
        Math.random() * width - width / 2,
        400,
        Math.random() * height - height / 8 - 100
      );

      cloud.rotation.x = 0.6;
      cloud.rotation.y = 0;
      cloud.rotation.z = Math.random() * 360;
      cloud.material.opacity = 0.8;

      this.cloudParticles.push(cloud);
      this.scene.add(cloud);
    }
  }

  initRenderer() {
    const {
      scene: {
        fog: { color },
      },
      size: { width, height },
    } = this;

    // Some M56 drivers advertise WebGL 2 but cannot link the weather shaders.
    const legacy = /(?:Chrome|Chromium)\/56\./.test(navigator.userAgent);
    this.renderer = legacy ? new THREE.WebGL1Renderer() : new THREE.WebGLRenderer();
    this.renderer.setClearColor(color);
    this.renderer.setSize(width, height);
  }

  appendDom() {
    this.target.appendChild(this.renderer.domElement);
  }

  dispose() {
    cancelAnimationFrame(this.frame);
    window.removeEventListener("resize", this.updateSize);
    this.rain.geometry.dispose();
    this.rain.material.map.dispose();
    this.rain.material.dispose();
    this.cloudGeometry.dispose();
    this.cloudMaterial.map.dispose();
    this.cloudMaterial.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
  }

  animate() {
    const {

      cloudParticles,
      rainGeometry,

      renderer,
      scene,
      camera,
    } = this;
    cloudParticles.forEach((v) => {
      v.position.x -= 0.1;
      if (v.position.x < -700) {
        v.position.x = 700;
      }
    });

    rainGeometry.verticesNeedUpdate = true;
    rainGeometry.vertices.forEach((p) => {
      const rangeY = { min: Math.random() * 200 - 340, max: 200 };
      const rangeZ = { min: -50, max: 10 };

      p.velocity -= 0.75;

      if (rangeZ.min < p.originalZ && p.originalZ < rangeZ.max) {
        p.y += p.velocity / 2;
      } else {
        p.y += p.velocity;
      }

      if (p.y < rangeY.min) {
        p.y = rangeY.max;
        p.velocity = 0;
      }
    });

    renderer.render(scene, camera);
    this.frame = requestAnimationFrame(() => {
      this.animate();
    });
  }
}
