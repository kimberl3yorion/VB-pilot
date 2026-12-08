/*
 * Minimal 2D volleyball: you (left, black dot) vs the computer (right, black dot).
 * Plain browser JavaScript. No libraries, no npm, no build step. No data is saved.
 *
 * Controls
 *   Move:  A / D   or  Left / Right arrows
 *   Jump:  W / Space  or  Up arrow
 *   R:     restart after the game ends (turn off with allowRestart: false)
 *
 * Use:
 *   <div id="volleyball-container"></div>
 *   <script src="volleyball.js"></script>
 *   <script> VolleyballGame.start(); </script>
 *
 * Options (all optional): container (id or element), allowRestart (default true),
 * totalRounds (default 10).
 */
(function () {
  "use strict";

  // ---------------------------------------------------------------- settings
  var W = 900, H = 500;
  var FPS = 60;

  var WHITE = "#ffffff";
  var BLACK = "#000000";
  var GRAY = "rgb(130,130,130)";

  var FLOOR = H;
  var PLAYER_R = 30;        // player dot size
  var BALL_R = 25;          // ball size
  var NET_W = 10;
  var NET_H = 165;
  var NET_X = W / 2;

  var GRAV_PLAYER = 0.6;
  var GRAV_BALL = 0.17;     // lower = floatier, slower ball
  var JUMP_V = -13.0;
  var SPEED_HUMAN = 6.0;
  var SPEED_AI = 5.0;       // lower this to make the computer easier, raise it to make it harder
  var MAX_BALL_SPEED = 9.0; // lower = slower ball
  var DEFAULT_TOTAL_ROUNDS = 10;
  var SERVE_DELAY = 45;     // frames the ball hangs before a serve drops

  function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }

  // ---------------------------------------------------------------- objects
  function Player(xMin, xMax, home, speed) {
    this.xMin = xMin;
    this.xMax = xMax;
    this.home = home;
    this.speed = speed;
    this.reset();
  }
  Player.prototype.reset = function () {
    this.x = this.home;
    this.y = FLOOR - PLAYER_R;
    this.vx = 0;
    this.vy = 0;
  };
  Player.prototype.groundY = function () {
    return FLOOR - PLAYER_R;
  };
  Player.prototype.onGround = function () {
    return this.y >= this.groundY() - 0.01;
  };
  Player.prototype.update = function (move, jump) {
    var oldX = this.x;
    if (jump && this.onGround()) this.vy = JUMP_V;
    this.vy += GRAV_PLAYER;
    this.x = clamp(this.x + move * this.speed, this.xMin, this.xMax);
    this.y += this.vy;
    if (this.y >= this.groundY()) {
      this.y = this.groundY();
      this.vy = 0;
    }
    this.vx = this.x - oldX;
  };

  function Ball() {
    this.x = 0; this.y = 0; this.vx = 0; this.vy = 0;
    this.active = false;
  }
  Ball.prototype.place = function (x, y) {
    this.x = x; this.y = y;
    this.vx = 0; this.vy = 0;
    this.active = false;
  };
  Ball.prototype.update = function () {
    if (!this.active) return;
    this.vy += GRAV_BALL;
    this.x += this.vx;
    this.y += this.vy;
    if (this.x < BALL_R) {
      this.x = BALL_R;
      this.vx = Math.abs(this.vx);
    } else if (this.x > W - BALL_R) {
      this.x = W - BALL_R;
      this.vx = -Math.abs(this.vx);
    }
    if (this.y < BALL_R) {
      this.y = BALL_R;
      this.vy = Math.abs(this.vy);
    }
  };
  Ball.prototype.limitSpeed = function () {
    var speed = Math.sqrt(this.vx * this.vx + this.vy * this.vy);
    if (speed > MAX_BALL_SPEED) {
      var k = MAX_BALL_SPEED / speed;
      this.vx *= k;
      this.vy *= k;
    }
  };

  // ---------------------------------------------------------------- collisions
  function ballVsPlayer(ball, p) {
    var dx = ball.x - p.x, dy = ball.y - p.y;
    var dist = Math.sqrt(dx * dx + dy * dy);
    var minD = BALL_R + PLAYER_R;
    if (dist >= minD) return;
    if (dist === 0) { dx = 0; dy = -1; dist = 1; }
    var nx = dx / dist, ny = dy / dist;
    ball.x = p.x + nx * minD;
    ball.y = p.y + ny * minD;
    var rvx = ball.vx - p.vx, rvy = ball.vy - p.vy;
    var vn = rvx * nx + rvy * ny;
    if (vn < 0) {
      // slightly lossy bounce; energy comes from the player's own movement
      ball.vx -= 1.95 * vn * nx;
      ball.vy -= 1.95 * vn * ny;
    }
    ball.limitSpeed();
  }

  function ballVsNet(ball) {
    var left = NET_X - NET_W / 2, right = NET_X + NET_W / 2;
    var top = FLOOR - NET_H;
    var cx = clamp(ball.x, left, right);
    var cy = clamp(ball.y, top, FLOOR);
    var dx = ball.x - cx, dy = ball.y - cy;
    var dist = Math.sqrt(dx * dx + dy * dy);
    if (dist >= BALL_R) return;
    var nx, ny;
    if (dist === 0) { // centre is inside the net: push out sideways
      nx = ball.vx <= 0 ? 1 : -1;
      ny = 0;
      ball.x = nx > 0 ? right + BALL_R : left - BALL_R;
    } else {
      nx = dx / dist;
      ny = dy / dist;
      ball.x = cx + nx * BALL_R;
      ball.y = cy + ny * BALL_R;
    }
    var vn = ball.vx * nx + ball.vy * ny;
    if (vn < 0) {
      ball.vx -= 1.8 * vn * nx;
      ball.vy -= 1.8 * vn * ny;
    }
  }

  // ---------------------------------------------------------------- computer opponent
  function AI() {
    this.noise = 0;
    this.timer = 0;
  }
  // Difficulty knobs: more NOISE = sloppier computer; SPEED_AI (top of file) = how fast it runs.
  AI.AIM_OFFSET = 4;           // how far behind the ball the computer stands (bigger = flatter hits)
  AI.NOISE = 22;               // random positioning error in pixels
  AI.HIT_HEIGHT = FLOOR - 170; // height of the ball centre where the computer wants to hit it
  AI.JUMP_LEAD = 10;           // start the jump this many frames before the ball gets there

  // Where (x) and when (frames) the ball will next be at height targetY, falling.
  AI.predict = function (ball, targetY) {
    var x = ball.x, y = ball.y, vx = ball.vx, vy = ball.vy;
    for (var t = 1; t < 600; t++) {
      vy += GRAV_BALL;
      x += vx;
      y += vy;
      if (x < BALL_R || x > W - BALL_R) {
        vx = -vx;
        x = clamp(x, BALL_R, W - BALL_R);
      }
      if (vy > 0 && y >= targetY) return { x: x, t: t };
    }
    return { x: x, t: 600 };
  };

  AI.prototype.decide = function (ball, me) {
    this.timer -= 1;
    if (this.timer <= 0) {
      this.noise = (Math.random() * 2 - 1) * AI.NOISE;
      this.timer = 50;
    }
    var incoming = ball.x > NET_X || ball.vx > 0.5;
    var jump = false;
    var target;
    if (incoming) {
      var pred = AI.predict(ball, AI.HIT_HEIGHT);
      // stand slightly behind the ball so the hit sends it back over the net
      target = pred.x + AI.AIM_OFFSET + this.noise;
      jump = ball.active && me.onGround() && pred.t <= AI.JUMP_LEAD && Math.abs(me.x - target) < 30;
    } else {
      target = me.home;
    }
    target = clamp(target, me.xMin, me.xMax);
    var dx = target - me.x;
    var move = Math.abs(dx) < me.speed ? 0 : (dx > 0 ? 1 : -1);
    return { move: move, jump: jump };
  };

  // ---------------------------------------------------------------- game
  function Game(opts) {
    this.totalRounds = opts.totalRounds || DEFAULT_TOTAL_ROUNDS;
    this.allowRestart = opts.allowRestart;
    var margin = NET_W / 2 + PLAYER_R;
    this.human = new Player(PLAYER_R, NET_X - margin, W / 4, SPEED_HUMAN);
    this.cpu = new Player(NET_X + margin, W - PLAYER_R, 3 * W / 4, SPEED_AI);
    this.ai = new AI();
    this.ball = new Ball();
    this.newGame();
  }

  Game.prototype.newGame = function () {
    this.round = 1;
    this.done = false;
    this.bestAir = 0;       // longest airtime this game, in seconds
    this.shownAir = 0;      // airtime of the last finished round, in seconds
    this.human.reset();     // players only go back to their start spots at the very start
    this.cpu.reset();
    this.startServe();
  };

  // New round: the players stay where they are, only the ball is put back.
  Game.prototype.startServe = function () {
    var server = (this.round - 1) % 2; // alternate: you serve first, then the computer, ...
    this.ball.place(server === 0 ? W / 4 : 3 * W / 4, 190);
    this.serveTimer = SERVE_DELAY;
    this.airFrames = 0;
    this.still = 0;
  };

  Game.prototype.airtime = function () {
    return this.ball.active ? this.airFrames / FPS : this.shownAir;
  };

  Game.prototype.endRound = function () {
    this.shownAir = this.airFrames / FPS;
    this.bestAir = Math.max(this.bestAir, this.shownAir);
    this.ball.active = false;
    if (this.round >= this.totalRounds) {
      this.done = true;
    } else {
      this.round += 1;
      this.startServe();
    }
  };

  Game.prototype.step = function (move, jump) {
    if (this.done) return;
    if (!this.ball.active) {
      this.serveTimer -= 1;
      if (this.serveTimer <= 0) this.ball.active = true;
    }
    var a = this.ai.decide(this.ball, this.cpu);
    this.human.update(move, jump);
    this.cpu.update(a.move, a.jump);
    this.ball.update();
    if (this.ball.active) {
      this.airFrames += 1;
      ballVsPlayer(this.ball, this.human);
      ballVsPlayer(this.ball, this.cpu);
      ballVsNet(this.ball);

      // No stall rule: the round only ends when the ball touches the floor.
      // Safety only: if the ball lies almost still for 3 seconds (for example balanced on
      // top of the net), give it a small random push so the game can never freeze.
      var speed = Math.sqrt(this.ball.vx * this.ball.vx + this.ball.vy * this.ball.vy);
      if (speed < 1.0) this.still += 1; else this.still = 0;
      if (this.still > 180) {
        this.ball.vx = (Math.random() < 0.5 ? -1 : 1) * 2;
        this.ball.vy = -2;
        this.still = 0;
      }

      if (this.ball.y + BALL_R >= FLOOR) this.endRound();
    }
  };

  Game.prototype.draw = function (ctx) {
    ctx.fillStyle = WHITE;
    ctx.fillRect(0, 0, W, H);

    ctx.fillStyle = BLACK;
    ctx.fillRect(NET_X - NET_W / 2, FLOOR - NET_H, NET_W, NET_H);
    circle(ctx, this.human.x, this.human.y, PLAYER_R, BLACK);
    circle(ctx, this.cpu.x, this.cpu.y, PLAYER_R, BLACK);
    circle(ctx, this.ball.x, this.ball.y, BALL_R, GRAY);

    ctx.fillStyle = BLACK;
    ctx.font = "24px Arial, Helvetica, sans-serif";
    ctx.textBaseline = "top";
    ctx.textAlign = "left";
    ctx.fillText("round: " + this.round + "/" + this.totalRounds, 16, 12);
    ctx.textAlign = "center";
    ctx.fillText("airtime: " + this.airtime().toFixed(1) + "s", W / 2, 12);
    ctx.textAlign = "right";
    ctx.fillText("best airtime: " + this.bestAir.toFixed(1) + "s", W - 16, 12);

    if (this.done) {
      ctx.textAlign = "center";
      ctx.font = "bold 56px Arial, Helvetica, sans-serif";
      ctx.fillText("Game over", W / 2, 150);
      ctx.font = "24px Arial, Helvetica, sans-serif";
      var sub = "Best airtime: " + this.bestAir.toFixed(1) + "s" +
        (this.allowRestart ? "  -  press R to play again" : "");
      ctx.fillText(sub, W / 2, 225);
    }
  };

  function circle(ctx, x, y, r, color) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(Math.round(x), Math.round(y), r, 0, Math.PI * 2);
    ctx.fill();
  }

  // ---------------------------------------------------------------- input + loop
  var GAME_KEYS = {
    ArrowLeft: 1, ArrowRight: 1, ArrowUp: 1, ArrowDown: 1, " ": 1,
    a: 1, d: 1, w: 1, A: 1, D: 1, W: 1
  };

  function start(options) {
    options = options || {};
    var opts = {
      totalRounds: options.totalRounds || DEFAULT_TOTAL_ROUNDS,
      allowRestart: options.allowRestart !== false
    };

    // find or create container
    var container = options.container;
    if (typeof container === "string") container = document.getElementById(container);
    if (!container) container = document.getElementById("volleyball-container");
    if (!container) {
      container = document.createElement("div");
      container.id = "volleyball-container";
      document.body.appendChild(container);
    }

    var canvas = document.createElement("canvas");
    canvas.width = W;
    canvas.height = H;
    canvas.style.maxWidth = "100%";
    canvas.style.height = "auto";
    canvas.style.border = "1px solid #ccc";
    canvas.style.display = "block";
    canvas.style.margin = "0 auto";
    container.innerHTML = "";
    container.appendChild(canvas);
    var ctx = canvas.getContext("2d");

    var game = new Game(opts);
    var down = {};
    var running = true;

    function onKeyDown(e) {
      if (GAME_KEYS[e.key]) e.preventDefault(); // stop the page from scrolling
      down[e.key.toLowerCase()] = true;
      if ((e.key === "r" || e.key === "R") && game.done && opts.allowRestart) game.newGame();
    }
    function onKeyUp(e) {
      down[e.key.toLowerCase()] = false;
    }
    function onBlur() { down = {}; }
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);

    function readInput() {
      var move = ((down["d"] || down["arrowright"]) ? 1 : 0) - ((down["a"] || down["arrowleft"]) ? 1 : 0);
      var jump = !!(down["w"] || down["arrowup"] || down[" "]);
      return { move: move, jump: jump };
    }

    // fixed 60 steps per second, independent of the screen refresh rate
    var STEP_MS = 1000 / FPS;
    var last = null, acc = 0;
    function frame(now) {
      if (!running) return;
      if (last === null) last = now;
      acc += Math.min(now - last, 100);
      last = now;
      while (acc >= STEP_MS) {
        var inp = readInput();
        game.step(inp.move, inp.jump);
        acc -= STEP_MS;
      }
      game.draw(ctx);
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);

    return {
      game: game,
      stop: function () {
        running = false;
        window.removeEventListener("keydown", onKeyDown);
        window.removeEventListener("keyup", onKeyUp);
        window.removeEventListener("blur", onBlur);
      }
    };
  }

  window.VolleyballGame = { start: start };
})();
