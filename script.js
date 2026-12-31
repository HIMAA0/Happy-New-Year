/* ===== config.js ===== */
/* Central configuration: target date, timings and copy */
(function (global) {
    'use strict';

    const app = (global.NewYear = global.NewYear || {});
    const isPreview = /[#?&]preview\b/.test(global.location.search + global.location.hash);
    // Adding or removing #preview on an open page reloads it
    global.addEventListener('hashchange', () => global.location.reload());

    app.config = Object.freeze({
        isPreview,
        target: isPreview ? Date.now() + 8000 : new Date(2027, 0, 1).getTime(),
        timings: Object.freeze({
            tickInterval: 250,
            openDelay: 1100,
            firstParagraphDelay: 600,
            paragraphStagger: 1400,
            heartInterval: 1100,
        }),
        messages: Object.freeze({
            readyTitle: 'كل سنة وإنتي طيبة يا قمر',
            defaultHint: 'مش هيتفتح غير لما ٢٠٢٧ تيجي',
            previewHint: 'دي تجربة: الظرف هيجهز بعد ٨ ثواني ✨',
            readyHint: 'يلا دوسي على القلب وافتحيه',
            lockedHint: 'بطلي فرك، لسه بدري',
        }),
    });
})(window);

/* ===== utils.js ===== */
/* Small shared DOM, math and accessibility helpers */
(function (global) {
    'use strict';

    const app = (global.NewYear = global.NewYear || {});

    app.utils = {
        // In preview mode nothing is read from or saved to the device
        previewing: /[#?&]preview\b/.test(global.location.search + global.location.hash),

        byId(id) {
            return document.getElementById(id);
        },

        all(selector, root = document) {
            return Array.from(root.querySelectorAll(selector));
        },

        reducedMotion() {
            return global.matchMedia('(prefers-reduced-motion: reduce)').matches;
        },

        random(min, max) {
            return min + Math.random() * (max - min);
        },

        pad(value) {
            return String(value).padStart(2, '0');
        },

        readStorage(key, fallback) {
            if (this.previewing) return fallback;
            try {
                const raw = global.localStorage.getItem(key);
                return raw === null ? fallback : JSON.parse(raw);
            } catch (_) {
                return fallback;
            }
        },

        writeStorage(key, value) {
            if (this.previewing) return;
            try {
                global.localStorage.setItem(key, JSON.stringify(value));
            } catch (_) {
                // Storage may be unavailable in private browsing
            }
        },
    };
})(window);

/* ===== audio.js ===== */
/* Looping Web Audio melody that plays while the letter is open */
(function (global) {
    'use strict';

    const app = (global.NewYear = global.NewYear || {});
    const MELODY = [523.25, 659.25, 783.99, 1046.5, 880, 783.99, 659.25, 698.46, 880, 1046.5, 987.77, 783.99];
    const NOTE_GAP = 0.45;
    const NOTE_LENGTH = 1.5;
    const LOOP_GAP = 0.6;

    function createAudio() {
        let context = null;
        let enabled = true;
        let wantsPlay = false;
        let loopTimer = null;
        let master = null;
        let scheduled = [];

        function getContext() {
            const AudioCtx = global.AudioContext || global.webkitAudioContext;
            if (!AudioCtx) return null;
            // iOS 16.4+: play even when the ringer switch is on silent
            if (global.navigator.audioSession) global.navigator.audioSession.type = 'playback';
            if (!context) context = new AudioCtx();
            if (context.state !== 'running') context.resume().catch(() => { });
            return context;
        }

        function schedulePhrase(start) {
            const audio = getContext();
            if (!audio || !master) return start;

            MELODY.forEach((frequency, index) => {
                const time = start + index * NOTE_GAP;

                // Fundamental + soft octave harmonic for a bell-like tone
                [
                    { type: 'sine', ratio: 1, peak: 0.2 },
                    { type: 'triangle', ratio: 2, peak: 0.04 },
                ].forEach(({ type, ratio, peak }) => {
                    const oscillator = audio.createOscillator();
                    const gain = audio.createGain();
                    oscillator.type = type;
                    oscillator.frequency.setValueAtTime(frequency * ratio, time);
                    gain.gain.setValueAtTime(0, time);
                    gain.gain.linearRampToValueAtTime(peak, time + 0.025);
                    gain.gain.exponentialRampToValueAtTime(0.0008, time + NOTE_LENGTH);
                    oscillator.connect(gain).connect(master);
                    oscillator.start(time);
                    oscillator.stop(time + NOTE_LENGTH + 0.05);
                    scheduled.push({ oscillator, endTime: time + NOTE_LENGTH + 0.05 });
                });
            });

            return start + (MELODY.length - 1) * NOTE_GAP + NOTE_LENGTH + LOOP_GAP;
        }

        function scheduleNext() {
            if (!wantsPlay || !enabled || !master) return;
            const audio = getContext();
            if (!audio) return;

            scheduled = scheduled.filter(({ endTime }) => endTime > audio.currentTime);
            const nextStart = schedulePhrase(audio.currentTime + 0.05);
            loopTimer = global.setTimeout(scheduleNext, Math.max(0, (nextStart - audio.currentTime) * 1000));
        }

        function startLoop() {
            if (!enabled || loopTimer !== null || master) return;
            const audio = getContext();
            if (!audio) return;

            master = audio.createGain();
            master.gain.value = 0.9;
            master.connect(audio.destination);
            scheduleNext();
        }

        function stopLoop() {
            if (loopTimer !== null) {
                global.clearTimeout(loopTimer);
                loopTimer = null;
            }
            scheduled.forEach(({ oscillator }) => {
                try {
                    oscillator.stop();
                } catch (_) {
                    // Already stopped
                }
            });
            scheduled = [];
            if (master) {
                master.disconnect();
                master = null;
            }
        }

        document.addEventListener('visibilitychange', () => {
            if (!context) return;
            if (document.hidden) context.suspend().catch(() => { });
            else context.resume().catch(() => { });
        });

        return {
            setPlaying(active) {
                wantsPlay = active;
                if (active) startLoop();
                else stopLoop();
            },
            isEnabled: () => enabled,
            toggle() {
                enabled = !enabled;
                if (enabled && wantsPlay) startLoop();
                else stopLoop();
                return enabled;
            },
        };
    }

    app.createAudio = createAudio;
})(window);

/* ===== countdown.js ===== */
/* Countdown timer: computes and renders days/hours/minutes/seconds */
(function (global) {
    'use strict';

    const app = (global.NewYear = global.NewYear || {});
    const { pad } = app.utils;

    const UNITS = [
        { label: 'يوم' },
        { label: 'ساعة' },
        { label: 'دقيقة' },
        { label: 'ثانية' },
    ];

    function createCountdown({ element, target, interval, onComplete }) {
        let timerId = null;
        let finished = false;

        const values = UNITS.map(({ label }) => {
            const card = document.createElement('div');
            card.className = 'countdown__unit';

            const number = document.createElement('b');
            number.className = 'countdown__value';
            number.textContent = '00';

            const caption = document.createElement('span');
            caption.className = 'countdown__label';
            caption.textContent = label;

            card.append(number, caption);
            element.append(card);
            return number;
        });

        function stop() {
            if (timerId !== null) {
                global.clearInterval(timerId);
                timerId = null;
            }
        }

        function render() {
            const seconds = Math.max(0, Math.ceil((target - Date.now()) / 1000));
            const parts = [
                Math.floor(seconds / 86400),
                Math.floor((seconds % 86400) / 3600),
                Math.floor((seconds % 3600) / 60),
                seconds % 60,
            ];

            values.forEach((node, index) => {
                const next = pad(parts[index]);
                if (node.textContent !== next) node.textContent = next;
            });

            if (seconds === 0 && !finished) {
                finished = true;
                stop();
                if (onComplete) onComplete();
            }
        }

        function start() {
            stop();
            finished = false;
            render();
            if (!finished) timerId = global.setInterval(render, interval);
        }

        return { start };
    }

    app.createCountdown = createCountdown;
})(window);

/* ===== envelope.js ===== */
/* Envelope interaction: locked shake, ready pulse and opening */
(function (global) {
    'use strict';

    const app = (global.NewYear = global.NewYear || {});

    function createEnvelope({ element, hintElement, messages, onOpen }) {
        let ready = false;
        let opened = false;
        let shakeTimer = null;
        let hintTimer = null;
        const idleHint = () => (app.utils.previewing ? messages.previewHint : messages.defaultHint);

        function setReady() {
            if (ready) return;
            ready = true;
            global.clearTimeout(hintTimer);
            element.classList.add('is-ready');
            element.setAttribute('aria-label', 'افتحي جوابك');
            if (hintElement) hintElement.textContent = messages.readyHint;
        }

        function shake() {
            element.classList.remove('is-shaking');
            void element.offsetWidth; // restart the CSS animation
            element.classList.add('is-shaking');
            global.clearTimeout(shakeTimer);
            shakeTimer = global.setTimeout(() => element.classList.remove('is-shaking'), 600);
            if (!hintElement) return;
            hintElement.textContent = messages.lockedHint;
            global.clearTimeout(hintTimer);
            hintTimer = global.setTimeout(() => { hintElement.textContent = idleHint(); }, 2500);
        }

        function handleClick() {
            if (!ready) {
                shake();
                return;
            }
            if (opened) return;

            opened = true;
            element.classList.add('is-open');
            element.disabled = true;
            if (onOpen) onOpen();
        }

        function reset() {
            opened = false;
            element.classList.remove('is-open', 'is-shaking');
            element.disabled = false;
        }

        element.addEventListener('click', handleClick);

        return {
            setReady,
            reset,
        };
    }

    app.createEnvelope = createEnvelope;
})(window);

/* ===== letter.js ===== */
/* Letter reveal: staggered paragraph fade-in and reset */
(function (global) {
    'use strict';

    const app = (global.NewYear = global.NewYear || {});
    const { all, reducedMotion } = app.utils;

    function createLetter({ view, element, timings }) {
        const paragraphs = all('.letter__body p', element);
        let timers = [];

        function clearTimers() {
            timers.forEach(global.clearTimeout);
            timers = [];
        }

        function reveal() {
            clearTimers();
            view.hidden = false;
            element.classList.add('is-revealed');
            global.scrollTo(0, 0);

            if (reducedMotion()) {
                paragraphs.forEach((paragraph) => paragraph.classList.add('is-visible'));
                return;
            }

            paragraphs.forEach((paragraph, index) => {
                const delay = timings.firstParagraphDelay + index * timings.paragraphStagger;
                timers.push(global.setTimeout(() => paragraph.classList.add('is-visible'), delay));
            });
        }

        function reset() {
            clearTimers();
            view.hidden = true;
            element.classList.remove('is-revealed');
            paragraphs.forEach((paragraph) => paragraph.classList.remove('is-visible'));
        }

        return { reveal, reset };
    }

    app.createLetter = createLetter;
})(window);

/* ===== fireworks.js ===== */
/* Canvas sky: twinkling stars, shooting stars and fireworks bursts */
(function (global) {
    'use strict';

    const app = (global.NewYear = global.NewYear || {});
    const { random, reducedMotion } = app.utils;

    function createSky(canvas) {
        const ctx = canvas.getContext('2d');
        const calm = reducedMotion();
        const stars = Array.from({ length: 110 }, () => ({
            x: Math.random(),
            y: Math.random(),
            size: random(0.8, 2.1),
            phase: random(0, Math.PI * 2),
            speed: random(0.0006, 0.0018),
        }));

        let width = 0;
        let height = 0;
        let frameId = null;
        let party = false;
        let celebrate = false;
        let particles = [];
        let shootingStars = [];
        let lastBurst = 0;

        function resize() {
            const dpr = Math.min(global.devicePixelRatio || 1, 2);
            width = global.innerWidth;
            height = global.innerHeight;
            canvas.width = Math.floor(width * dpr);
            canvas.height = Math.floor(height * dpr);
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            if (calm) draw(0);
        }

        function spawnShootingStar(xRatio) {
            shootingStars.push({
                x: xRatio !== undefined ? xRatio * width : random(width * 0.15, width * 0.9),
                y: random(0, height * 0.28),
                vx: random(-6, -3.5),
                vy: random(2, 4),
                life: 1,
            });
        }

        function spawnBurst(x, y) {
            const hue = random(0, 360);
            const count = Math.floor(random(44, 68));
            for (let i = 0; i < count; i += 1) {
                const angle = (i / count) * Math.PI * 2 + random(-0.08, 0.08);
                const speed = random(1, 3.6);
                particles.push({
                    x, y, px: x, py: y,
                    vx: Math.cos(angle) * speed,
                    vy: Math.sin(angle) * speed,
                    life: 1,
                    decay: random(0.008, 0.016),
                    hue: hue + random(-18, 18),
                    size: random(1.5, 2.8),
                });
            }
            if (particles.length > 700) particles.splice(0, particles.length - 700);
        }

        function draw(time) {
            ctx.clearRect(0, 0, width, height);

            stars.forEach((star) => {
                ctx.globalAlpha = calm
                    ? 0.65
                    : 0.28 + 0.55 * (0.5 + 0.5 * Math.sin(time * star.speed + star.phase));
                ctx.fillStyle = '#fff8e8';
                ctx.beginPath();
                ctx.arc(star.x * width, star.y * height, star.size, 0, Math.PI * 2);
                ctx.fill();
            });
            ctx.globalAlpha = 1;

            if (party && !calm) {
                if (Math.random() < (celebrate ? 0.025 : 0.012)) {
                    spawnBurst(random(width * 0.12, width * 0.88), random(height * 0.08, height * 0.46));
                }
                if (shootingStars.length === 0 && Math.random() < 0.003) spawnShootingStar();
            }

            shootingStars = shootingStars.filter((star) => star.life > 0);
            ctx.strokeStyle = '#fff0c4';
            ctx.lineWidth = 1.6;
            shootingStars.forEach((star) => {
                star.px = star.x;
                star.py = star.y;
                star.x += star.vx;
                star.y += star.vy;
                star.life -= 0.018;
                ctx.globalAlpha = Math.max(star.life, 0);
                ctx.beginPath();
                ctx.moveTo(star.px, star.py);
                ctx.lineTo(star.x, star.y);
                ctx.stroke();
            });
            ctx.globalAlpha = 1;

            particles = particles.filter((particle) => particle.life > 0);
            ctx.lineCap = 'round';
            particles.forEach((particle) => {
                particle.px = particle.x;
                particle.py = particle.y;
                particle.x += particle.vx;
                particle.y += particle.vy;
                particle.vx *= 0.99;
                particle.vy = particle.vy * 0.99 + 0.032;
                particle.life -= particle.decay;
                ctx.globalAlpha = Math.max(particle.life, 0);
                ctx.strokeStyle = `hsl(${particle.hue}, 92%, 68%)`;
                ctx.lineWidth = particle.size;
                ctx.beginPath();
                ctx.moveTo(particle.px, particle.py);
                ctx.lineTo(particle.x, particle.y);
                ctx.stroke();
            });
            ctx.globalAlpha = 1;
        }

        function loop(time) {
            draw(time);
            frameId = global.requestAnimationFrame(loop);
        }

        function start() {
            resize();
            global.addEventListener('resize', resize);

            if (calm) return;

            document.addEventListener('visibilitychange', () => {
                if (document.hidden) {
                    if (frameId !== null) {
                        global.cancelAnimationFrame(frameId);
                        frameId = null;
                    }
                } else if (frameId === null) {
                    frameId = global.requestAnimationFrame(loop);
                }
            });

            frameId = global.requestAnimationFrame(loop);
        }

        function burstAt(x, y) {
            if (calm) return;
            const now = Date.now();
            if (now - lastBurst < 140) return;
            lastBurst = now;
            spawnBurst(x, y);
        }

        function starShower() {
            if (calm) return;
            let launched = 0;
            const timer = global.setInterval(() => {
                spawnShootingStar(random(0.25, 1));
                if (Math.random() < 0.45) {
                    burstAt(random(width * 0.15, width * 0.85), random(height * 0.1, height * 0.42));
                }
                launched += 1;
                if (launched >= 12) global.clearInterval(timer);
            }, 180);
        }

        return {
            start,
            burstAt,
            starShower,
            setParty: (value) => { party = value; },
            setCelebrate: (value) => { celebrate = value; },
        };
    }

    app.createSky = createSky;
})(window);

/* ===== hearts.js ===== */
/* Floating hearts emitted after the letter is revealed */
(function (global) {
    'use strict';

    const app = (global.NewYear = global.NewYear || {});
    const { random, reducedMotion } = app.utils;
    const COLORS = ['#ff7a9c', '#f2c46d', '#ff9eb8', '#e4527a'];

    function createHearts({ interval }) {
        let timer = null;

        function spawn() {
            const heart = document.createElement('span');
            heart.className = 'heart';
            heart.setAttribute('aria-hidden', 'true');
            heart.textContent = '♥';
            heart.style.left = `${random(0, 96)}%`;
            heart.style.fontSize = `${random(14, 36)}px`;
            heart.style.setProperty('--drift', `${random(-60, 60)}px`);
            heart.style.setProperty('--duration', `${random(5, 8)}s`);
            heart.style.setProperty('--heart-color', COLORS[Math.floor(Math.random() * COLORS.length)]);
            heart.addEventListener('animationend', () => heart.remove(), { once: true });
            document.body.append(heart);
        }

        return {
            start() {
                if (reducedMotion() || timer !== null) return;
                spawn();
                timer = global.setInterval(spawn, interval);
            },
            stop() {
                if (timer !== null) {
                    global.clearInterval(timer);
                    timer = null;
                }
                app.utils.all('.heart').forEach((heart) => heart.remove());
            },
        };
    }

    app.createHearts = createHearts;
})(window);

/* ===== reasons.js ===== */
/* Flip cards with heartfelt reasons she is loved */
(function (global) {
    'use strict';

    const app = (global.NewYear = global.NewYear || {});

    const REASONS = [
        {
            icon: '♥',
            title: 'ضحكتك',
            reason: 'بحب ضحكتك أوي، وبحب إني أكون السبب فيها، حتى لو عملت عبيط عشان أضحكك.'
        },
        {
            icon: '♪',
            title: 'صوتك',
            reason: 'ممكن أكون مش طايق اليوم كله، وأول ما أسمع صوتك أحس إن الدنيا هديت شوية.'
        },
        {
            icon: '☂',
            title: 'اهتمامك بيا',
            reason: 'بحب اوي اهتمامك بيا اه ساعات بتفقدي الذاكرة بس عارف ان جواكي بتحاولي وبتضايقي وبجد انا كفايه عندي محاولتك بالدنيا وما فيها.'
        },
        {
            icon: '✦',
            title: 'تفاصيلك الصغيرة',
            reason: 'الحاجات اللي يمكن إنتي متاخديش بالك منها، أنا واخد بالي منها وبحبها.. حتى أبسط تصرفاتك.'
        },
        {
            icon: '⌂',
            title: 'وجودك',
            reason: 'مش لازم نعمل حاجة ولا نتكلم في موضوع مهم، كفاية إنك موجودة وإننا مع بعض.'
        },
        {
            icon: '☾',
            title: 'رخامتك',
            reason: 'آه بتستفزيني وبتطلعي ميتيني ساعات، بس لو مبقتيش ترخمي عليا هحس إن في حاجة ناقصة.'
        },
        {
            icon: '♡',
            title: 'إنك إنتي',
            reason: 'مش محتاج سبب معين عشان أحبك، أنا بحبك بطريقتك، بعفويتك، بعيوبك قبل مميزاتك.'
        },
        {
            icon: '∞',
            title: 'الأمان معاكي',
            reason: 'بحب إني أقدر أكون على طبيعتي معاكي، من غير ما أفكر هقول إيه أو هبان إزاي.'
        },
        {
            icon: '☀',
            title: 'يومي معاكي',
            reason: 'حتى لو يومي كان طويل ومتعب، رسالة منك أو مكالمة صغيرة بتفرق معايا أكتر ما تتخيلي.'
        },
        {
            icon: '✨',
            title: 'كل اللي جاي',
            reason: 'بحب إن لسه قدامنا أيام كتير نعيشها سوا، وضحك وذكريات وخروجات وحاجات نفسنا نعملها.'
        },
        {
            icon: '❤️',
            title: 'سنة جديدة وإنتي معايا',
            reason: 'مش عايز من السنة الجديدة غير إنك تفضلي فيها، ونفضل نختار بعض كل يوم، ونعيش سوا حاجات كتير حلوة.. نفسي كل سنة تعدي ألاقيكي لسه أحلى حاجة فيها.'
        }
    ];

    function createReasons({ element }) {
        const cards = REASONS.map(({ icon, title, reason }) => {
            const card = document.createElement('button');
            card.type = 'button';
            card.className = 'reason-card';
            card.setAttribute('aria-pressed', 'false');
            card.setAttribute('aria-label', `اقلبي: ${title}`);

            card.innerHTML = `
                <span class="reason-card__inner">
                    <span class="reason-card__face reason-card__front">
                        <span class="reason-card__heart" aria-hidden="true"></span>
                        <span class="reason-card__prompt"></span>
                    </span>
                    <span class="reason-card__face reason-card__back"></span>
                </span>`;
            card.querySelector('.reason-card__heart').textContent = icon;
            card.querySelector('.reason-card__prompt').textContent = title;
            card.querySelector('.reason-card__back').textContent = reason;

            card.addEventListener('click', () => {
                const revealed = card.classList.toggle('is-revealed');
                card.setAttribute('aria-pressed', String(revealed));
                card.setAttribute('aria-label', revealed ? reason : `اقلبي: ${title}`);
            });

            element.append(card);
            return card;
        });

        return {
            reset() {
                cards.forEach((card, index) => {
                    card.classList.remove('is-revealed');
                    card.setAttribute('aria-pressed', 'false');
                    card.setAttribute('aria-label', `اقلبي: ${REASONS[index].title}`);
                });
            },
        };
    }

    app.createReasons = createReasons;
})(window);

/* ===== daily.js ===== */
/* A little love note that changes daily */
(function (global) {
    'use strict';

    const app = (global.NewYear = global.NewYear || {});

    const NOTES = [
        'بحبك اوي يا اغلي ما عندي، ولو محدش قالك النهارده إنك قمر وجميلة وحلوة ف انا بقولك اهو انتي اجمل واحلي ما رأته عيني.',
    ];

    function dayOfYear(date) {
        const start = new Date(date.getFullYear(), 0, 0);
        return Math.floor((date - start) / 86400000);
    }

    function initDaily({ textElement, dateElement }) {
        const today = new Date();
        if (textElement) textElement.textContent = NOTES[dayOfYear(today) % NOTES.length];
        if (dateElement) {
            try {
                dateElement.textContent = new Intl.DateTimeFormat('ar-EG', {
                    weekday: 'long',
                    day: 'numeric',
                    month: 'long',
                }).format(today);
            } catch (_) {
                dateElement.textContent = today.toLocaleDateString();
            }
        }
    }

    app.initDaily = initDaily;
})(window);

/* ===== secret.js ===== */
/* A wax-sealed mini note with one extra secret line */
(function (global) {
    'use strict';

    const app = (global.NewYear = global.NewYear || {});

    const SECRET = 'أنا من ساعة ما بدأت أعملك الويب سايت دي وأنا بفكر فيكي، وكل ما أخلص حاجة أتخيلك وإنتي بتشوفيها وبتبتسمي.. وأقعد أبتسم لوحدي. يمكن السايت دي فيها كلام كتير، بس الحقيقة إن ولا كلام هيعرف يوصف إنتي غالية عندي قد إيه.. بحبك يا أحلى حاجة في أيامي ♥';
    function initSecret({ button, textElement }) {
        let opened = false;

        button.addEventListener('click', () => {
            if (opened) return;
            opened = true;
            button.classList.add('is-opened');
            button.setAttribute('aria-expanded', 'true');
            button.disabled = true;
            textElement.textContent = SECRET;
            textElement.hidden = false;
        });

        return {
            reset() {
                opened = false;
                button.classList.remove('is-opened');
                button.setAttribute('aria-expanded', 'false');
                button.disabled = false;
                textElement.hidden = true;
                textElement.textContent = '';
            },
        };
    }

    app.initSecret = initSecret;
})(window);

/* ===== wishes.js ===== */
/* One wish only: Santa flies it all the way to the moon */
(function (global) {
    'use strict';

    const app = (global.NewYear = global.NewYear || {});
    const { byId, reducedMotion, random } = app.utils;
    const STORAGE_KEY = 'newyear.wish.v2';

    const START = { x: 92, y: 340 };
    const END = { x: 148, y: 188 };
    const MOON = { x: 290, y: 105 };
    const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
    const bezier = (a, b, c, d, t) => {
        const u = 1 - t;
        return u * u * u * a + 3 * u * u * t * b + 3 * u * t * t * c + t * t * t * d;
    };

    function createWishes({ form, input, onArrive }) {
        const scene = byId('moon-scene');
        const sleigh = byId('ms-sleigh');
        const letter = byId('ms-letter');
        const trail = byId('ms-trail');
        const reply = byId('moon-reply');
        const kept = byId('wish-kept');
        const keptText = byId('wish-kept-text');
        let wish = '';
        let frame = null;

        const place = (node, x, y, scale = 1, angle = 0) =>
            node.setAttribute('transform', `translate(${x} ${y}) rotate(${angle}) scale(${scale})`);

        function say(text) {
            if (reply.textContent !== text) reply.textContent = text;
            reply.hidden = !text;
        }

        function showArrived() {
            place(sleigh, END.x, END.y, 0.8, -8);
            letter.setAttribute('opacity', '0');
            scene.classList.add('is-arrived');
            say('وصلت يا رفروفتي! القمر خدها وشالها في عينيه ♥');
            keptText.textContent = wish;
            kept.hidden = false;
            form.hidden = true;
        }

        function sparkle(x, y) {
            const dot = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
            dot.setAttribute('cx', x + random(-8, 8));
            dot.setAttribute('cy', y + random(-8, 8));
            dot.setAttribute('r', random(1, 3));
            dot.classList.add('ms-spark');
            dot.addEventListener('animationend', () => dot.remove(), { once: true });
            trail.append(dot);
        }

        // 0-1.2s: letter goes into the sack, 1.2-5.2s: flight, 5.2-6.4s: delivery
        function fly() {
            let start = null;
            const step = (now) => {
                if (start === null) start = now;
                const ms = now - start;

                if (ms < 1200) {
                    const t = ease(ms / 1200);
                    letter.setAttribute('opacity', '1');
                    place(letter, 200 - 129 * t, 390 - 61 * t - Math.sin(t * Math.PI) * 70, 1.6 - t);
                    say('بابا نويل بيحط أمنيتك في الشنطة...');
                } else if (ms < 5200) {
                    const t = ease((ms - 1200) / 4000);
                    const x = bezier(START.x, 330, 20, END.x, t);
                    const y = bezier(START.y, 330, 220, END.y, t);
                    letter.setAttribute('opacity', '0');
                    place(sleigh, x, y, 1 - 0.2 * t, -8 - Math.sin(t * Math.PI) * 10);
                    sparkle(x - 36, y + 14);
                    say('طالعين على القمر أهو...');
                } else if (ms < 6400) {
                    const t = ease((ms - 5200) / 1200);
                    letter.setAttribute('opacity', '1');
                    place(
                        letter,
                        END.x - 24 + (MOON.x - END.x + 24) * t,
                        END.y - 16 + (MOON.y - END.y + 16) * t - Math.sin(t * Math.PI) * 55,
                        0.8 + 0.55 * t,
                        352 * t,
                    );
                    sparkle(END.x + (MOON.x - END.x) * t, END.y + (MOON.y - END.y) * t - Math.sin(t * Math.PI) * 55);
                } else {
                    frame = null;
                    showArrived();
                    if (onArrive) onArrive();
                    return;
                }
                frame = global.requestAnimationFrame(step);
            };
            frame = global.requestAnimationFrame(step);
        }

        function load() {
            if (frame !== null) global.cancelAnimationFrame(frame);
            frame = null;
            const saved = app.utils.readStorage(STORAGE_KEY, '');
            wish = typeof saved === 'string' ? saved : '';
            trail.replaceChildren();
            if (wish) {
                showArrived();
                return;
            }
            scene.classList.remove('is-arrived');
            place(sleigh, START.x, START.y);
            letter.setAttribute('opacity', '0');
            say('');
            input.value = '';
            form.hidden = false;
            kept.hidden = true;
        }

        form.addEventListener('submit', (event) => {
            event.preventDefault();
            const text = input.value.trim();
            if (!text || wish) return;
            wish = text;
            app.utils.writeStorage(STORAGE_KEY, wish);
            input.blur();
            form.hidden = true;
            if (reducedMotion()) {
                showArrived();
                return;
            }
            scene.scrollIntoView({ behavior: 'smooth', block: 'center' });
            fly();
        });

        load();
        return { reload: load };
    }

    app.createWishes = createWishes;
})(window);

/* ===== reveal.js ===== */
/* Smooth scroll reveal for the extras sections */
(function (global) {
    'use strict';

    const app = (global.NewYear = global.NewYear || {});
    const { all, reducedMotion } = app.utils;

    function initReveal(root) {
        const targets = all('.reveal', root);
        if (!('IntersectionObserver' in global) || reducedMotion()) {
            targets.forEach((node) => node.classList.add('is-in'));
            return;
        }

        const observer = new IntersectionObserver((entries) => {
            entries.forEach((entry) => {
                if (!entry.isIntersecting) return;
                entry.target.classList.add('is-in');
                observer.unobserve(entry.target);
            });
        }, { threshold: 0 });

        targets.forEach((node) => observer.observe(node));
    }

    app.initReveal = initReveal;
})(window);

/* ===== main.js ===== */
/* Application bootstrap: wires the independent modules together */
(function (global) {
    'use strict';

    const app = global.NewYear;
    const {
        config,
        utils,
        createAudio,
        createCountdown,
        createEnvelope,
        createLetter,
        createSky,
        createHearts,
        createReasons,
        initDaily,
        initSecret,
        createWishes,
        initReveal,
    } = app;
    const { byId } = utils;

    function init() {
        const elements = {
            home: byId('home'),
            title: byId('title'),
            envelope: byId('env'),
            time: byId('time'),
            hint: byId('hint'),
            letterView: byId('letter-view'),
            letter: byId('letter'),
            replay: byId('replay'),
            fireworkBtn: byId('firework-btn'),
            reasons: byId('reasons'),
            dailyText: byId('daily-text'),
            dailyDate: byId('daily-date'),
            secretBtn: byId('secret-btn'),
            secretText: byId('secret-text'),
            wishForm: byId('wish-form'),
            wishInput: byId('wish-input'),
            sound: byId('sound-toggle'),
            sky: byId('sky'),
        };

        if (config.isPreview) elements.hint.textContent = config.messages.previewHint;

        const audio = createAudio();
        const sky = createSky(elements.sky);
        const hearts = createHearts({ interval: config.timings.heartInterval });
        const reasons = createReasons({ element: elements.reasons });
        const secret = initSecret({ button: elements.secretBtn, textElement: elements.secretText });
        const wishesBoard = createWishes({
            form: elements.wishForm,
            input: elements.wishInput,
            onArrive: () => sky.starShower(),
        });
        initReveal(elements.letterView);

        let openTimer = null;
        let letterOpen = false;

        const countdown = createCountdown({
            element: elements.time,
            target: config.target,
            interval: config.timings.tickInterval,
            onComplete: () => {
                envelope.setReady();
                elements.time.hidden = true;
                sky.setParty(true);
                elements.title.textContent = config.messages.readyTitle;
            },
        });

        const envelope = createEnvelope({
            element: elements.envelope,
            hintElement: elements.hint,
            messages: config.messages,
            onOpen: () => {
                audio.setPlaying(true);
                elements.sound.classList.toggle('is-playing', audio.isEnabled());
                sky.setCelebrate(true);
                sky.burstAt(global.innerWidth * 0.3, global.innerHeight * 0.3);
                sky.burstAt(global.innerWidth * 0.7, global.innerHeight * 0.35);
                clearTimeout(openTimer);
                openTimer = global.setTimeout(() => {
                    letterOpen = true;
                    elements.home.hidden = true;
                    initDaily({ textElement: elements.dailyText, dateElement: elements.dailyDate });
                    letter.reveal();
                    hearts.start();
                }, config.timings.openDelay);
            },
        });

        const letter = createLetter({
            view: elements.letterView,
            element: elements.letter,
            timings: config.timings,
        });

        elements.sound.addEventListener('click', () => {
            const enabled = audio.toggle();
            elements.sound.setAttribute('aria-pressed', String(enabled));
            elements.sound.setAttribute('aria-label', enabled ? 'كتم الصوت' : 'تشغيل الصوت');
            elements.sound.classList.toggle('is-muted', !enabled);
            elements.sound.classList.toggle('is-playing', enabled && letterOpen);
        });

        elements.fireworkBtn.addEventListener('click', () => {
            sky.starShower();
            sky.burstAt(global.innerWidth * 0.25, global.innerHeight * 0.28);
            global.setTimeout(() => sky.burstAt(global.innerWidth * 0.75, global.innerHeight * 0.32), 260);
            global.setTimeout(() => sky.burstAt(global.innerWidth * 0.5, global.innerHeight * 0.22), 520);
        });

        // Tap the night sky anywhere to launch a firework while the letter is open
        document.addEventListener('click', (event) => {
            if (!letterOpen) return;
            if (event.target.closest('button, input, form, a, .letter, .extras')) return;
            sky.burstAt(event.clientX, event.clientY);
        });

        elements.replay.addEventListener('click', () => {
            clearTimeout(openTimer);
            letterOpen = false;
            audio.setPlaying(false);
            elements.sound.classList.remove('is-playing');
            hearts.stop();
            if (utils.previewing) wishesBoard.reload();
            secret.reset();
            reasons.reset();
            letter.reset();
            envelope.reset();
            elements.home.hidden = false;
            global.scrollTo(0, 0);
        });

        // Tap the header 3 times quickly to enter (or leave) preview mode
        const header = elements.title.parentElement;
        let taps = [];
        header.style.userSelect = header.style.webkitUserSelect = 'none';
        header.style.touchAction = 'manipulation';
        header.addEventListener('click', () => {
            const now = Date.now();
            taps = taps.filter((time) => now - time < 1200).concat(now);
            if (taps.length < 3) return;
            taps = [];
            global.location.hash = config.isPreview ? '' : 'preview';
        });

        // Keep the layout fixed: block pinch and double-click zoom
        ['gesturestart', 'gesturechange', 'dblclick'].forEach((type) => {
            document.addEventListener(type, (event) => event.preventDefault(), { passive: false });
        });

        sky.start();
        countdown.start();
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})(window);

/* ===== no pinch zoom (iOS ignores the viewport setting) ===== */
document.addEventListener('touchmove', (event) => {
    if (event.touches.length > 1) event.preventDefault();
}, { passive: false });

// Stop a two-finger pinch as soon as the second finger lands
document.addEventListener('touchstart', (event) => {
    if (event.touches.length > 1) event.preventDefault();
}, { passive: false });
