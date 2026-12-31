(() => {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const STORE_KEY = 'jev-console:v1';
  const MAX_FILE_BYTES = 2 * 1024 * 1024;
  const MAX_STATE_CHARS = 120000;
  const MAX_CUSTOM_QUESTIONS = 5;
  const DEFAULT_THRESHOLD = 0.65;

  const PROVIDERS = {
    'opencode-go': {
      label: 'OpenCode Go',
      endpoint: '/api/opencode-go/systemone/',
      model: 'jev-1.14',
    },
    typesafe: {
      label: 'TypeSafe 直连',
      endpoint: 'https://api.typesafe.ai/v1/systemone',
      model: 'jev-latest',
    },
    openrouter: {
      label: 'OpenRouter',
      endpoint: 'https://openrouter.ai/api/v1/systemone',
      model: 'typesafe/jev-1.14',
    },
    vercel: {
      label: 'Vercel AI Gateway',
      endpoint: 'https://ai-gateway.vercel.sh/typesafe/v1/systemone',
      model: 'typesafe-ai/jev',
    },
    custom: {
      label: '自定义兼容端点',
      endpoint: '',
      model: '',
    },
  };

  const DEFAULT_CUSTOM_QUESTIONS = [
    {
      id: 'q1',
      type: 'choice',
      instructions: '这段材料属于哪一类？',
      choiceRaw: '直接处理 | 信息清楚，可以立即执行\n需要复核 | 有歧义或风险，需要人工再看\n拒绝 | 不应继续处理',
      yesCriteria: '',
      noCriteria: '',
      scoreRaw: '低\n中\n高',
    },
  ];

  const SCENARIOS = [
    {
      id: 'triage',
      index: '01',
      tag: 'Routing',
      title: '工单分诊',
      description: '判断去向、紧急程度与是否需要今天处理。',
      placeholder: '粘贴一条工单、邮件或用户反馈，例如：\n\n今天上午开始，后台订单页面一直显示 500，客服无法处理任何退款，已经影响十几位客户。',
      sample: '今天上午开始，后台订单页面一直显示 500，客服无法处理任何退款。我们已经重启过一次服务，但问题仍然存在。现在有十几位客户在等回复，其中两位要求今天就退款。',
      questions: [
        {
          id: 'route',
          label: '处理去向',
          type: 'choice',
          instructions: '这段材料最主要应该交给哪个处理队列？',
          summary: '在 5 个处理队列中选择一个',
          criteria: {
            账号与权限: '登录、身份、权限或个人资料问题',
            账单与退款: '付款、订阅、发票或退款问题',
            技术与故障: '报错、服务中断、集成或产品缺陷',
            销售与商务: '报价、采购、合作或销售咨询',
            产品反馈: '功能建议、体验反馈或非故障问题',
          },
        },
        {
          id: 'urgency',
          label: '处理紧急度',
          type: 'score',
          instructions: '这件事需要多快得到处理？',
          summary: '在“可以等待”到“今天处理”之间评分',
          criteria: ['可以等待', '本周内处理', '今天必须处理'],
        },
        {
          id: 'human_today',
          label: '今天人工处理',
          type: 'noul',
          instructions: '这段材料是否需要在今天之内由人工直接介入处理？',
          summary: '返回“需要”的概率',
        },
      ],
    },
    {
      id: 'review',
      index: '02',
      tag: 'Safety',
      title: '内容审核',
      description: '给出放行、复核或拦截，并评估风险强度。',
      placeholder: '粘贴评论、帖子、投稿或待发布内容。适合先由 Jev 给出固定处置建议，再决定是否人工复核。',
      sample: '这个卖家就是骗子，大家别再买了。我已经连续三天联系不到人，订单号 A-1042，退款也一直没有到账。',
      questions: [
        {
          id: 'decision',
          label: '处置建议',
          type: 'choice',
          instructions: '按照一般社区内容规则，这段材料最合适的处置是什么？',
          summary: '在放行、复核、拦截中选择',
          criteria: {
            放行: '内容可以正常发布或保留，没有明显风险',
            人工复核: '内容边界不清，可能涉及争议、隐私或上下文缺失',
            拦截: '内容明显违反常见安全或平台规则',
          },
        },
        {
          id: 'risk',
          label: '风险强度',
          type: 'score',
          instructions: '这段材料的内容风险有多强？',
          summary: '从无明显风险到明显高风险',
          criteria: ['无明显风险', '存在边界风险', '明显高风险'],
        },
        {
          id: 'policy_risk',
          label: '涉及规则风险',
          type: 'noul',
          instructions: '这段材料是否涉及骚扰、仇恨、自伤、违法交易、隐私泄露或明显欺诈中的至少一种？',
          summary: '返回“涉及”的概率',
        },
      ],
    },
    {
      id: 'sentiment',
      index: '03',
      tag: 'Voice',
      title: '反馈情绪',
      description: '识别情绪方向、强烈程度与是否需要回复。',
      placeholder: '粘贴用户评论、客服对话或问卷反馈。Jev 返回的是情绪概率，不会替你生成回复文字。',
      sample: '说实话我本来很喜欢这个产品，但这次更新之后连最基本的功能都找不到。我知道你们团队很努力，只是现在用起来真的很挫败。',
      questions: [
        {
          id: 'sentiment',
          label: '主要情绪',
          type: 'choice',
          instructions: '这段材料表达的主要情绪是什么？',
          summary: '在正向、中性、负向、混合中选择',
          criteria: {
            正向: '满意、喜欢、感谢或明确认可',
            中性: '以事实陈述为主，情绪不明显',
            负向: '不满、失望、愤怒或明确批评',
            混合: '同时包含明显的正负情绪',
          },
        },
        {
          id: 'intensity',
          label: '情绪强度',
          type: 'score',
          instructions: '这段材料中的情绪有多强？',
          summary: '从平静陈述到强烈情绪',
          criteria: ['平静或轻微', '明显但克制', '强烈且突出'],
        },
        {
          id: 'reply_needed',
          label: '需要回应',
          type: 'noul',
          instructions: '这段材料是否明确期待得到回应、解释或后续处理？',
          summary: '返回“需要回应”的概率',
        },
      ],
    },
    {
      id: 'match',
      index: '04',
      tag: 'Match',
      title: '匹配判断',
      description: '判断候选与要求是否匹配，并给出匹配强度。',
      placeholder: '把“要求”和“候选材料”一起放入，例如职位要求与简历、活动规则与投稿、采购标准与报价。',
      sample: '要求：熟练 TypeScript，有 React 项目经验，能使用 Node.js 开发 API。\n候选：三年 Web 前端经验，主要使用 Vue 和 JavaScript；有两次参与 Node.js 后端维护，但没有独立设计 API；TypeScript 只在课程项目中使用过。',
      questions: [
        {
          id: 'meets',
          label: '明确满足要求',
          type: 'noul',
          instructions: '根据材料中的要求与候选信息，候选是否明确满足全部关键要求？',
          summary: '返回“全部满足”的概率',
        },
        {
          id: 'fit',
          label: '整体匹配度',
          type: 'score',
          instructions: '候选与材料中要求的整体匹配程度如何？',
          summary: '从不匹配到高度匹配',
          criteria: ['不匹配', '部分匹配', '基本匹配', '高度匹配'],
        },
        {
          id: 'gap',
          label: '主要差距',
          type: 'choice',
          instructions: '候选与要求之间最主要的差距是什么？',
          summary: '选择最主要的一项差距',
          criteria: {
            技能差距: '缺少核心技术、工具或方法',
            经验差距: '有相关能力，但项目深度或年限不足',
            条件差距: '地点、时间、资格或其他硬性条件不满足',
            信息不足: '材料缺少足够信息来确认要求',
          },
        },
      ],
    },
    {
      id: 'quality',
      index: '05',
      tag: 'Quality',
      title: '文档质检',
      description: '判断内容是否可用，并定位最需要修的地方。',
      placeholder: '粘贴文章、说明书、报告或作业草稿。Jev 不会改写正文，只会判断质量位置和最突出的缺陷。',
      sample: '本报告说明系统升级的主要变化。升级期间部分用户可能无法登录。我们建议在凌晨操作。旧版本将于以后停止使用。',
      questions: [
        {
          id: 'ready',
          label: '可以直接使用',
          type: 'noul',
          instructions: '这段材料是否可以不经明显修改，直接作为最终版本使用？',
          summary: '返回“可直接使用”的概率',
        },
        {
          id: 'quality',
          label: '完成质量',
          type: 'score',
          instructions: '这段材料作为最终交付内容的质量如何？',
          summary: '从需要重写到可直接使用',
          criteria: ['需要重写', '需要明显修订', '只需小幅修改', '可直接使用'],
        },
        {
          id: 'issue',
          label: '首要问题',
          type: 'choice',
          instructions: '这段材料最需要优先修复的问题是什么？',
          summary: '选择最突出的一项问题',
          criteria: {
            结构: '段落组织、顺序或章节关系不清楚',
            表达: '句子含混、冗长或难以理解',
            完整度: '缺少关键信息、步骤或结论',
            准确性: '存在可能的错误、矛盾或不可靠陈述',
            格式: '排版、标记或视觉层级需要调整',
          },
        },
      ],
    },
    {
      id: 'inbox',
      index: '06',
      tag: 'Inbox',
      title: '消息优先级',
      description: '区分工作、通知、营销与垃圾信息，并排优先级。',
      placeholder: '粘贴一封邮件、聊天消息或通知。Jev 会判断类型、优先级和是否需要采取行动。',
      sample: '明早九点前请确认最终版本，客户会在十点开会使用。文件在共享盘里，昨晚的修改还没有合并，发布前需要你再看一遍。',
      questions: [
        {
          id: 'category',
          label: '消息类型',
          type: 'choice',
          instructions: '这条消息最主要属于哪一类？',
          summary: '在 5 类消息中选择一种',
          criteria: {
            工作事务: '需要同事、客户或协作者处理的工作信息',
            个人事务: '与私人生活、家庭或朋友有关的信息',
            系统通知: '由系统或服务自动发出的状态和提醒',
            营销推广: '促销、订阅或商业推广内容',
            垃圾信息: '无关、欺诈或明显低价值的信息',
          },
        },
        {
          id: 'priority',
          label: '处理优先级',
          type: 'score',
          instructions: '这条消息需要多高的处理优先级？',
          summary: '从可以忽略到立即处理',
          criteria: ['可以忽略', '稍后查看', '今天查看', '立即处理'],
        },
        {
          id: 'action',
          label: '需要采取行动',
          type: 'noul',
          instructions: '阅读者是否需要执行某个明确动作、回复或完成某项任务？',
          summary: '返回“需要行动”的概率',
        },
      ],
    },
    {
      id: 'custom',
      index: '07',
      tag: 'Build',
      title: '自定义判断',
      description: '自己定义选项、条件或评分量表，最多同时问五个问题。',
      placeholder: '粘贴要判断的文本。右侧可以自己定义选项判断、是/否判断或分级评分。',
      sample: '这是一段用于测试自定义 Jev 判断的示例材料。它可以被你的问题、选项和评分量表重新解释。',
      questions: [],
    },
  ];

  function clone(value) {
    return JSON.parse(JSON.stringify(value));
  }

  function loadStore() {
    let raw = null;
    try {
      raw = JSON.parse(localStorage.getItem(STORE_KEY) || 'null');
    } catch {
      raw = null;
    }

    const provider = raw?.settings?.provider && PROVIDERS[raw.settings.provider]
      ? raw.settings.provider
      : 'opencode-go';
    const preset = PROVIDERS[provider];

    return {
      settings: {
        provider,
        endpoint:
          typeof raw?.settings?.endpoint === 'string' && raw.settings.endpoint.trim()
            ? raw.settings.endpoint.trim()
            : preset.endpoint,
        model:
          typeof raw?.settings?.model === 'string' && raw.settings.model.trim()
            ? raw.settings.model.trim()
            : preset.model,
        apiKey: typeof raw?.settings?.apiKey === 'string' ? raw.settings.apiKey : '',
        threshold:
          Number.isFinite(Number(raw?.settings?.threshold))
            ? Math.min(1, Math.max(0, Number(raw.settings.threshold)))
            : DEFAULT_THRESHOLD,
        longContext: raw?.settings?.longContext === true,
      },
      activeId: SCENARIOS.some((s) => s.id === raw?.activeId) ? raw.activeId : 'triage',
      customQuestions:
        Array.isArray(raw?.customQuestions) && raw.customQuestions.length
          ? sanitizeCustomQuestions(raw.customQuestions)
          : clone(DEFAULT_CUSTOM_QUESTIONS),
    };
  }

  function sanitizeCustomQuestions(list) {
    return list
      .slice(0, MAX_CUSTOM_QUESTIONS)
      .map((q, i) => ({
        id: typeof q?.id === 'string' && q.id ? q.id : `q${i + 1}`,
        type: ['choice', 'noul', 'score'].includes(q?.type) ? q.type : 'choice',
        instructions: typeof q?.instructions === 'string' ? q.instructions : '',
        choiceRaw: typeof q?.choiceRaw === 'string' ? q.choiceRaw : '',
        yesCriteria: typeof q?.yesCriteria === 'string' ? q.yesCriteria : '',
        noCriteria: typeof q?.noCriteria === 'string' ? q.noCriteria : '',
        scoreRaw: typeof q?.scoreRaw === 'string' ? q.scoreRaw : '低\n中\n高',
      }));
  }

  const store = loadStore();
  const runtime = {
    activeId: store.activeId,
    settings: store.settings,
    customQuestions: store.customQuestions,
    fileMeta: null,
    lastResult: null,
    isRunning: false,
    toastTimer: 0,
    runController: null,
    runToken: 0,
    sessionId:
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? `jev-${crypto.randomUUID()}`
        : `jev-${Date.now()}-${Math.random().toString(36).slice(2)}`,
  };

  function saveStore() {
    try {
      localStorage.setItem(
        STORE_KEY,
        JSON.stringify({
          settings: runtime.settings,
          activeId: runtime.activeId,
          customQuestions: runtime.customQuestions,
        })
      );
    } catch {
      toast('浏览器无法保存设置，本次仍可继续使用。');
    }
  }

  function activeScenario() {
    return SCENARIOS.find((s) => s.id === runtime.activeId) || SCENARIOS[0];
  }

  function typeLabel(type) {
    return type === 'choice' ? '选项' : type === 'noul' ? '是否' : '评分';
  }

  function pct(value, digits = 0) {
    const n = Number(value);
    if (!Number.isFinite(n)) return '—';
    return `${(Math.max(0, Math.min(1, n)) * 100).toFixed(digits)}%`;
  }

  function scoreLevelsText(criteria) {
    return Array.isArray(criteria) ? `${criteria.length} 级评分` : '评分';
  }

  function questionSummary(q) {
    if (q.summary) return q.summary;
    if (q.type === 'choice') {
      return `${Object.keys(q.criteria || {}).length} 个选项`;
    }
    if (q.type === 'score') {
      return scoreLevelsText(q.criteria);
    }
    return '返回“是”的概率';
  }

  function parseChoiceRaw(raw) {
    const criteria = {};
    String(raw)
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .forEach((line) => {
        const parts = line.split('|');
        const key = (parts.shift() || '').trim();
        if (!key) return;
        const description = parts.join('|').trim();
        criteria[key] = description || key;
      });
    return criteria;
  }

  function parseScoreRaw(raw) {
    return String(raw)
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .slice(0, 10);
  }

  function customQuestionToQuestion(cq, index) {
    const q = {
      id: `q${index + 1}`,
      label: `问题 ${index + 1}`,
      type: cq.type,
      instructions: cq.instructions.trim(),
      summary: cq.instructions.trim(),
    };

    if (cq.type === 'choice') {
      q.criteria = parseChoiceRaw(cq.choiceRaw);
      q.summary = `${Object.keys(q.criteria).length} 个自定义选项`;
    } else if (cq.type === 'score') {
      q.criteria = parseScoreRaw(cq.scoreRaw);
      q.summary = `${q.criteria.length} 级自定义评分`;
    } else {
      q.summary = '自定义是/否概率判断';
      const yes = cq.yesCriteria.trim();
      const no = cq.noCriteria.trim();
      if (yes || no) q.criteria = { true: yes, false: no };
    }

    return q;
  }

  function displayQuestions() {
    if (runtime.activeId === 'custom') {
      return runtime.customQuestions.map(customQuestionToQuestion);
    }
    return activeScenario().questions.map((q) => clone(q));
  }

  function apiQuestions(questions) {
    const out = {};
    for (const q of questions) {
      const item = {
        type: q.type,
        instructions: q.instructions,
      };
      if (q.type === 'choice' || q.type === 'score') {
        item.criteria = q.criteria;
      } else if (q.criteria) {
        item.criteria = q.criteria;
      }
      out[q.id] = item;
    }
    return out;
  }

  function validateQuestions(questions) {
    if (!questions.length) return '至少需要一个判断问题。';
    for (let i = 0; i < questions.length; i++) {
      const q = questions[i];
      if (!q.instructions) return `问题 ${i + 1} 还没有填写判断内容。`;
      if (q.type === 'choice' && Object.keys(q.criteria || {}).length < 2) {
        return `问题 ${i + 1} 至少需要两个选项。`;
      }
      if (q.type === 'score' && (!Array.isArray(q.criteria) || q.criteria.length < 2)) {
        return `问题 ${i + 1} 至少需要两个评分等级。`;
      }
    }
    return '';
  }

  function toast(message) {
    const el = $('toast');
    if (!el) return;
    el.textContent = message;
    el.classList.add('is-show');
    clearTimeout(runtime.toastTimer);
    runtime.toastTimer = setTimeout(() => el.classList.remove('is-show'), 2200);
  }

  function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
      return navigator.clipboard.writeText(text).catch(() => fallbackCopy(text));
    }
    return Promise.resolve(fallbackCopy(text));
  }

  function fallbackCopy(text) {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.cssText = 'position:fixed;top:0;left:0;opacity:0;pointer-events:none';
    document.body.appendChild(area);
    area.select();
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch {
      ok = false;
    }
    area.remove();
    return ok;
  }

  /* ============================================================
     场景与问题摘要
     ============================================================ */

  function renderScenarios() {
    const grid = $('scenario-grid');
    grid.replaceChildren();

    SCENARIOS.forEach((scenario) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'jv-scenario';
      button.dataset.scenario = scenario.id;
      button.setAttribute('aria-pressed', scenario.id === runtime.activeId ? 'true' : 'false');

      const top = document.createElement('span');
      top.className = 'jv-scenario__top';

      const index = document.createElement('span');
      index.className = 'jv-scenario__index';
      index.textContent = scenario.index;

      const tag = document.createElement('span');
      tag.className = 'jv-scenario__tag';
      tag.textContent = scenario.tag;

      top.append(index, tag);

      const title = document.createElement('strong');
      title.textContent = scenario.title;

      const description = document.createElement('p');
      description.textContent = scenario.description;

      button.append(top, title, description);
      button.addEventListener('click', () => selectScenario(scenario.id));
      grid.appendChild(button);
    });
  }

  function selectScenario(id, options = {}) {
    if (!SCENARIOS.some((s) => s.id === id)) return;
    const changed = runtime.activeId !== id;
    if (changed && runtime.runController) {
      runtime.runToken += 1;
      runtime.runController.abort();
      runtime.runController = null;
      setRunning(false);
    }
    runtime.activeId = id;
    saveStore();

    document.querySelectorAll('.jv-scenario').forEach((button) => {
      const active = button.dataset.scenario === id;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-pressed', active ? 'true' : 'false');
    });

    if (changed || options.force) {
      resetResult();
      runtime.lastResult = null;
    }

    const scenario = activeScenario();
    $('active-scenario-title').textContent = scenario.title;
    $('active-scenario-desc').textContent = scenario.description;
    $('material').placeholder = scenario.placeholder;

    const questions = displayQuestions();
    renderQuestionBrief(questions);
    renderCustomEditor();

    if (options.focus) {
      $('material').focus();
    }
  }

  function renderQuestionBrief(questions) {
    const box = $('question-brief');
    box.replaceChildren();
    box.hidden = runtime.activeId === 'custom';
    $('edit-in-custom').hidden = runtime.activeId === 'custom';

    questions.forEach((q, index) => {
      const row = document.createElement('div');
      row.className = 'jv-brief-row';

      const num = document.createElement('span');
      num.className = 'jv-brief-row__num';
      num.textContent = String(index + 1).padStart(2, '0');

      const copy = document.createElement('div');
      const label = document.createElement('b');
      label.textContent = q.label;
      const summary = document.createElement('small');
      summary.textContent = q.type === 'choice'
        ? q.summary || questionSummary(q)
        : q.type === 'score'
          ? q.summary || questionSummary(q)
          : q.summary || questionSummary(q);
      copy.append(label, summary);

      const badge = document.createElement('span');
      badge.className = 'jv-type-badge';
      badge.textContent = typeLabel(q.type);

      row.append(num, copy, badge);
      box.appendChild(row);
    });
  }

  /* ============================================================
     自定义问题编辑器
     ============================================================ */

  function renderCustomEditor() {
    const editor = $('custom-editor');
    const isCustom = runtime.activeId === 'custom';
    editor.hidden = !isCustom;
    if (!isCustom) return;

    const list = $('custom-list');
    list.replaceChildren();
    $('add-question').disabled = runtime.customQuestions.length >= MAX_CUSTOM_QUESTIONS;

    runtime.customQuestions.forEach((question, index) => {
      list.appendChild(buildCustomCard(question, index));
    });
  }

  function customField(labelText, control, helpText) {
    const wrap = document.createElement('label');
    wrap.className = 'jv-cq-field';
    const label = document.createElement('span');
    label.textContent = labelText;
    wrap.append(label, control);
    if (helpText) {
      const help = document.createElement('p');
      help.className = 'jv-cq-help';
      help.textContent = helpText;
      wrap.appendChild(help);
    }
    return wrap;
  }

  function buildCustomCard(question, index) {
    const card = document.createElement('div');
    card.className = 'jv-cq';
    card.dataset.customIndex = String(index);

    const head = document.createElement('div');
    head.className = 'jv-cq-head';

    const number = document.createElement('strong');
    number.textContent = `问题 ${String(index + 1).padStart(2, '0')}`;

    const type = document.createElement('select');
    [
      ['choice', '选项判断'],
      ['noul', '是 / 否'],
      ['score', '分级评分'],
    ].forEach(([value, label]) => {
      const option = document.createElement('option');
      option.value = value;
      option.textContent = label;
      option.selected = question.type === value;
      type.appendChild(option);
    });

    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'jv-cq-remove';
    remove.textContent = '×';
    remove.title = runtime.customQuestions.length > 1 ? '删除这个问题' : '至少保留一个问题';
    remove.disabled = runtime.customQuestions.length <= 1;

    head.append(number, type, remove);

    const instructions = document.createElement('textarea');
    instructions.value = question.instructions;
    instructions.rows = 3;
    instructions.spellcheck = false;
    instructions.placeholder = '例如：这段材料最应该交给哪个团队？';
    instructions.addEventListener('input', () => {
      question.instructions = instructions.value;
      saveStore();
    });

    card.append(head, customField('判断问题', instructions));

    if (question.type === 'choice') {
      const choices = document.createElement('textarea');
      choices.value = question.choiceRaw;
      choices.rows = 5;
      choices.spellcheck = false;
      choices.placeholder = '直接处理 | 信息清楚，可以立即执行\n需要复核 | 有歧义或风险\n拒绝 | 不应继续处理';
      choices.addEventListener('input', () => {
        question.choiceRaw = choices.value;
        saveStore();
      });
      card.appendChild(
        customField('选项，一行一个', choices, '使用“选项名 | 适用条件”可以让判断边界更清楚。')
      );
    } else if (question.type === 'score') {
      const levels = document.createElement('textarea');
      levels.value = question.scoreRaw;
      levels.rows = 5;
      levels.spellcheck = false;
      levels.placeholder = '低\n中\n高';
      levels.addEventListener('input', () => {
        question.scoreRaw = levels.value;
        saveStore();
      });
      card.appendChild(
        customField('评分等级，一行一级', levels, '至少两级、最多十级，从低到高排列。Jev 返回概率加权分数。')
      );
    } else {
      const grid = document.createElement('div');
      grid.className = 'jv-cq-grid2';

      const yes = document.createElement('input');
      yes.type = 'text';
      yes.value = question.yesCriteria;
      yes.placeholder = '例如：明确要求今天就处理';
      yes.addEventListener('input', () => {
        question.yesCriteria = yes.value;
        saveStore();
      });

      const no = document.createElement('input');
      no.type = 'text';
      no.value = question.noCriteria;
      no.placeholder = '例如：没有时间要求';
      no.addEventListener('input', () => {
        question.noCriteria = no.value;
        saveStore();
      });

      grid.append(
        customField('“是”的边界（可选）', yes),
        customField('“否”的边界（可选）', no)
      );
      card.appendChild(grid);
    }

    type.addEventListener('change', () => {
      question.type = type.value;
      saveStore();
      renderCustomEditor();
    });

    remove.addEventListener('click', () => {
      if (runtime.customQuestions.length <= 1) return;
      runtime.customQuestions.splice(index, 1);
      saveStore();
      renderCustomEditor();
    });

    return card;
  }

  function addCustomQuestion() {
    if (runtime.customQuestions.length >= MAX_CUSTOM_QUESTIONS) return;
    const number = runtime.customQuestions.length + 1;
    runtime.customQuestions.push({
      id: `q${Date.now()}`,
      type: 'choice',
      instructions: `问题 ${number} 要判断什么？`,
      choiceRaw: '选项 A | 描述 A\n选项 B | 描述 B',
      yesCriteria: '',
      noCriteria: '',
      scoreRaw: '低\n中\n高',
    });
    saveStore();
    renderCustomEditor();
  }

  function copyActiveScenarioToCustom() {
    if (runtime.activeId === 'custom') return;
    const current = activeScenario();
    const mapped = current.questions.map((q, index) => ({
      id: `q${Date.now()}-${index}`,
      type: q.type,
      instructions: q.instructions,
      choiceRaw:
        q.type === 'choice'
          ? Object.entries(q.criteria || {})
              .map(([key, description]) => `${key} | ${description}`)
              .join('\n')
          : '',
      yesCriteria: q.type === 'noul' ? q.criteria?.true || '' : '',
      noCriteria: q.type === 'noul' ? q.criteria?.false || '' : '',
      scoreRaw: q.type === 'score' ? (q.criteria || []).join('\n') : '低\n中\n高',
    }));

    runtime.customQuestions = mapped.slice(0, MAX_CUSTOM_QUESTIONS);
    runtime.activeId = 'custom';
    saveStore();
    renderScenarios();
    selectScenario('custom', { force: true });
    toast(`已把“${current.title}”复制到自定义判断。`);
  }

  /* ============================================================
     输入与文件
     ============================================================ */

  function estimateTokens(text) {
    const cjk = (text.match(/[\u3400-\u9fff\u3040-\u30ff\uac00-\ud7af]/g) || []).length;
    const rest = Math.max(0, text.length - cjk);
    return Math.ceil(cjk * 0.78 + rest / 4);
  }

  function updateInputStats() {
    const text = $('material').value;
    const count = text.length;
    const tokens = estimateTokens(text);
    $('input-stats').textContent = count
      ? `${count.toLocaleString('zh-CN')} 字符 · 约 ${tokens.toLocaleString('zh-CN')} tokens`
      : '0 字符';
    $('drop-hint').hidden = count > 0 || !!runtime.fileMeta;
  }

  function clearFileMeta() {
    runtime.fileMeta = null;
    $('file-chip').hidden = true;
    $('file-name').textContent = '';
  }

  async function readTextFile(file) {
    if (!file) return;
    if (file.size > MAX_FILE_BYTES) {
      throw new Error('文件超过 2 MB。请先截取相关部分，或把内容粘贴到输入框。');
    }

    const name = file.name || '未命名文件';
    const lower = name.toLowerCase();
    const allowed = /\.(txt|md|markdown|json|jsonl|csv|tsv|log|xml|ya?ml|html?|css|m?js|cjs|ts|tsx|jsx|py|java|c|h|cpp|hpp|cs|go|rs|rb|php|sql|ini|toml|conf|text)$/i;
    if (!allowed.test(lower)) {
      throw new Error('当前只读取纯文本类文件。PNG/JPEG 图片与 PDF、DOCX 暂不在此工具中解析。');
    }

    const text = await file.text();
    if (text.includes('\u0000')) {
      throw new Error('这个文件看起来是二进制内容，无法作为文本读取。');
    }
    if (text.length > MAX_STATE_CHARS) {
      throw new Error(`文件文本超过 ${MAX_STATE_CHARS.toLocaleString('zh-CN')} 字符。请截取与判断最相关的部分。`);
    }

    $('material').value = text;
    runtime.fileMeta = {
      name,
      type: file.type || 'text/plain',
      size: file.size,
    };
    $('file-name').textContent = `${name} · ${formatBytes(file.size)}`;
    $('file-chip').hidden = false;
    updateInputStats();
    $('material').focus();
    toast(`已读取 ${name}`);
  }

  function formatBytes(bytes) {
    if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }

  /* ============================================================
     设置
     ============================================================ */

  function updateKeyState() {
    const state = $('key-state');
    state.classList.toggle('is-on', !!runtime.settings.apiKey);
    state.classList.toggle('is-off', !runtime.settings.apiKey);
    const dot = document.createElement('span');
    dot.className = 'jv-dot';
    state.replaceChildren(
      dot,
      document.createTextNode(
        runtime.settings.apiKey
          ? `${PROVIDERS[runtime.settings.provider]?.label || 'Jev'} 已配置`
          : '未配置 API'
      )
    );
  }

  function applyProviderPreset(provider, forceFields) {
    const preset = PROVIDERS[provider];
    if (!preset) return;
    $('provider-select').value = provider;
    if (forceFields) {
      $('endpoint-input').value = preset.endpoint;
      $('model-input').value = preset.model;
    }
  }

  function openSettings() {
    const s = runtime.settings;
    $('provider-select').value = s.provider;
    $('endpoint-input').value = s.endpoint;
    $('model-input').value = s.model;
    $('api-key-input').value = '';
    $('api-key-input').type = 'password';
    $('toggle-key').textContent = '显示';
    $('api-key-input').placeholder = s.apiKey ? '已保存，留空则保持不变' : '粘贴 API Key';
    $('key-hint').textContent = s.apiKey
      ? '已有一个密钥保存在当前浏览器。留空保存不会覆盖它。'
      : '密钥只写入当前浏览器的 localStorage，不经过本站服务器。';
    $('threshold-input').value = String(Math.round(s.threshold * 100));
    $('threshold-output').textContent = pct(s.threshold);
    $('long-context-input').checked = s.longContext;
    $('connect-status').textContent = '';
    $('connect-status').className = 'jv-connect-status';
    $('settings-dialog').showModal();
  }

  function saveSettings(event) {
    event.preventDefault();
    const endpoint = $('endpoint-input').value.trim();
    const model = $('model-input').value.trim();
    if (!endpoint || !model) {
      toast('接口地址和模型名称都不能为空。');
      return;
    }

    try {
      const url = new URL(endpoint, location.origin);
      if (!/^https?:$/.test(url.protocol)) throw new Error('protocol');
    } catch {
      toast('接口地址需要是完整的 http 或 https URL。');
      return;
    }

    const pendingKey = $('api-key-input').value.trim();
    const provider = $('provider-select').value;
    const endpointChanged = provider !== runtime.settings.provider || endpoint !== runtime.settings.endpoint;
    runtime.settings = {
      provider,
      endpoint,
      model,
      apiKey: pendingKey || (endpointChanged ? '' : runtime.settings.apiKey),
      threshold: Number($('threshold-input').value) / 100,
      longContext: $('long-context-input').checked,
    };
    saveStore();
    updateKeyState();
    $('settings-dialog').close();
    toast('Jev 连接设置已保存。');
  }

  function clearKey() {
    runtime.settings.apiKey = '';
    saveStore();
    $('api-key-input').value = '';
    $('api-key-input').placeholder = '粘贴 API Key';
    $('key-hint').textContent = '密钥已从当前浏览器清除。';
    updateKeyState();
    toast('已清除保存的 API Key。');
  }

  function deriveModelsUrl(endpoint) {
    try {
      const url = new URL(endpoint, location.origin);
      if (/\/systemone\/?$/.test(url.pathname)) {
        const trailingSlash = /\/systemone\/$/.test(url.pathname);
        url.pathname = url.pathname.replace(
          /\/systemone\/?$/,
          trailingSlash ? '/models/' : '/models'
        );
      } else {
        url.pathname = `${url.pathname.replace(/\/+$/, '')}/models`;
      }
      url.search = '';
      url.hash = '';
      return url.toString();
    } catch {
      return '';
    }
  }

  async function testConnection() {
    const status = $('connect-status');
    const endpoint = $('endpoint-input').value.trim();
    const provider = $('provider-select').value;
    const endpointChanged = provider !== runtime.settings.provider || endpoint !== runtime.settings.endpoint;
    const key = $('api-key-input').value.trim() || (endpointChanged ? '' : runtime.settings.apiKey);
    const modelsUrl = deriveModelsUrl(endpoint);

    status.className = 'jv-connect-status';
    if (!modelsUrl) {
      status.textContent = '请先填写完整的接口地址。';
      status.classList.add('is-err');
      return;
    }
    if (!key) {
      status.textContent = '请先填写 API Key。';
      status.classList.add('is-err');
      return;
    }

    const button = $('test-connection');
    button.disabled = true;
    status.textContent = '正在请求模型列表…';

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 20000);
    try {
      const response = await fetch(modelsUrl, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${key}`,
          Accept: 'application/json',
        },
        signal: controller.signal,
      });
      const text = await response.text();
      let data = null;
      try {
        data = JSON.parse(text);
      } catch {
        data = null;
      }

      if (!response.ok) {
        const message = extractError(data, text);
        throw new Error(`${response.status} · ${message}`);
      }

      const count = Array.isArray(data?.data) ? data.data.length : Array.isArray(data) ? data.length : 0;
      status.textContent = count
        ? `连接成功，当前密钥可取到 ${count} 个模型。`
        : '连接成功，接口可以访问。';
      status.classList.add('is-ok');
    } catch (error) {
      status.textContent =
        error?.name === 'AbortError'
          ? '连接超时，请检查网络、代理或接口地址。'
          : error?.message?.includes('Failed to fetch') || error instanceof TypeError
            ? '浏览器无法连接该地址，可能是网络限制或接口未开放 CORS。'
            : `连接失败：${error?.message || String(error)}`;
      status.classList.add('is-err');
    } finally {
      clearTimeout(timer);
      button.disabled = false;
    }
  }

  /* ============================================================
     请求与结果
     ============================================================ */

  function resetResult() {
    $('result-empty').hidden = false;
    $('result-loading').hidden = true;
    $('result-error').hidden = true;
    $('result-content').hidden = true;
    $('answers').replaceChildren();
    $('raw-response').textContent = '';
    $('copy-result').disabled = true;
    $('result-status').textContent = '等待运行';
  }

  function setResultState(state) {
    $('result-empty').hidden = state !== 'empty';
    $('result-loading').hidden = state !== 'loading';
    $('result-error').hidden = state !== 'error';
    $('result-content').hidden = state !== 'content';
  }

  function setRunning(running) {
    runtime.isRunning = running;
    const button = $('run-judge');
    button.disabled = running;
    button.classList.toggle('is-loading', running);
    button.querySelector('span').textContent = running ? '正在判断…' : '开始判断';
  }

  function buildState(text) {
    if (!runtime.fileMeta) return text;
    return {
      file_name: runtime.fileMeta.name,
      file_type: runtime.fileMeta.type,
      content: text,
    };
  }

  async function runJudge() {
    if (runtime.isRunning) return;
    const runToken = ++runtime.runToken;
    const scenarioId = runtime.activeId;
    const text = $('material').value.trim();

    if (!text) {
      showError('还没有材料', '请先粘贴一段文字或上传一个文本文件。', '输入越完整，Jev 的判断越稳定。');
      $('material').focus();
      return;
    }
    if (text.length > MAX_STATE_CHARS) {
      showError(
        '材料过长',
        `当前 ${text.length.toLocaleString('zh-CN')} 字符，超过本工具 ${MAX_STATE_CHARS.toLocaleString('zh-CN')} 字符的上限。`,
        '请截取与当前判断最相关的部分，或拆分后分别判断。'
      );
      return;
    }
    if (!runtime.settings.apiKey) {
      showError('尚未配置 API Key', 'Jev 请求需要你自己的 API Key。', '点击页面右上角的设置按钮，选择接入预设并保存密钥。');
      openSettings();
      return;
    }

    const questions = displayQuestions();
    const validationError = validateQuestions(questions);
    if (validationError) {
      showError('判断设置不完整', validationError, '检查右侧的场景问题或自定义选项后再运行。');
      return;
    }

    const request = {
      model: runtime.settings.model,
      state: buildState(text),
      questions: apiQuestions(questions),
    };

    setRunning(true);
    setResultState('loading');
    $('result-status').textContent = '请求中';
    $('copy-result').disabled = true;

    const started = performance.now();
    const controller = new AbortController();
    runtime.runController = controller;
    const timer = setTimeout(() => controller.abort(), 90000);

    try {
      const headers = {
        Authorization: `Bearer ${runtime.settings.apiKey}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      };
      const supportsLongContextHeader =
        runtime.settings.provider === 'typesafe' || runtime.settings.provider === 'custom';
      if (supportsLongContextHeader && (runtime.settings.longContext || text.length > 24000)) {
        headers['TypeSafe-Danger-Zone-Long-Context'] = 'true';
      }
      if (runtime.settings.provider === 'openrouter' && /^https?:/.test(location.origin)) {
        headers['HTTP-Referer'] = location.origin;
        headers['X-Title'] = 'Michael Jev Console';
      }
      if (runtime.settings.provider === 'opencode-go') {
        headers['x-opencode-session'] = runtime.sessionId;
      }

      const response = await fetch(runtime.settings.endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify(request),
        signal: controller.signal,
      });
      const textBody = await response.text();
      let data = null;
      try {
        data = JSON.parse(textBody);
      } catch {
        data = null;
      }

      if (!response.ok) {
        const error = new Error(extractError(data, textBody));
        error.status = response.status;
        error.payload = data;
        throw error;
      }
      if (!data || !data.answers || typeof data.answers !== 'object') {
        throw new Error('接口返回成功，但响应中没有 answers 字段。');
      }
      if (runToken !== runtime.runToken || runtime.activeId !== scenarioId) return;

      const duration = Math.round(performance.now() - started);
      runtime.lastResult = {
        scenario: activeScenario().title,
        request,
        response: data,
        duration,
        questions,
        createdAt: new Date().toISOString(),
      };
      renderResult(runtime.lastResult);
      $('result-status').textContent = `完成 · ${duration} ms`;
      $('copy-result').disabled = false;
    } catch (error) {
      if (runToken !== runtime.runToken) return;
      const aborted = error?.name === 'AbortError';
      const status = error?.status || 0;
      const message = aborted ? '请求超过 90 秒仍未完成。' : error?.message || String(error);
      showError(
        aborted ? '请求超时' : status ? `请求失败 · HTTP ${status}` : '请求失败',
        message,
        errorHint(status, message)
      );
      $('result-status').textContent = aborted ? '超时' : '失败';
    } finally {
      clearTimeout(timer);
      if (runtime.runController === controller) runtime.runController = null;
      if (runToken === runtime.runToken) setRunning(false);
    }
  }

  function extractError(data, fallback) {
    if (typeof data?.error?.message === 'string') return data.error.message;
    if (typeof data?.message === 'string') return data.message;
    if (typeof data?.detail === 'string') return data.detail;
    if (Array.isArray(data?.detail)) {
      return data.detail.map((item) => item?.msg || String(item)).join('；');
    }
    if (data && typeof data === 'object') {
      try {
        return JSON.stringify(data).slice(0, 500);
      } catch {
        return fallback.slice(0, 500) || '未知错误';
      }
    }
    return String(fallback || '未知错误').slice(0, 500);
  }

  function errorHint(status, message) {
    if (status === 401) return '检查 API Key 是否完整、是否属于当前接入服务。';
    if (status === 402) return '账户额度不足，请到对应平台补充余额或检查计费设置。';
    if (status === 403) return '密钥没有访问该模型或接口的权限。';
    if (status === 429) return '请求过于频繁，稍等片刻再试。';
    if (status === 451) return '服务端按当前网络地区拒绝访问。可在设置中切换到 OpenRouter 或 Vercel AI Gateway。';
    if (status === 400 || status === 422) return '检查模型名、接口地址和自定义选项；若材料很长，可打开长上下文模式。';
    if (status === 404 && runtime.settings.provider === 'opencode-go') {
      return 'OpenCode Go 内置代理没有启动。请使用 npm run dev 或 npm run preview 打开本站，而不是直接双击 HTML。';
    }
    if (/failed to fetch|networkerror|load failed/i.test(message)) {
      return '浏览器没有拿到响应。通常是网络限制、代理问题，或该接口未允许浏览器跨域访问。';
    }
    return '可打开“原始响应”或浏览器开发者工具查看更具体的错误内容。';
  }

  function showError(title, message, hint) {
    setResultState('error');
    $('error-title').textContent = title;
    $('error-message').textContent = message;
    $('error-hint').textContent = hint || '';
    $('copy-result').disabled = true;
  }

  function answerLabel(question, key, answer) {
    if (question.criteria && !Array.isArray(question.criteria) && question.criteria[key]) {
      return String(question.criteria[key]);
    }
    if (answer?.legend?.[key]) return String(answer.legend[key]);
    return String(key);
  }

  function nearestScoreLevel(question, answer) {
    const probabilities = answer.probabilities || {};
    let topKey = null;
    let topValue = -1;
    Object.entries(probabilities).forEach(([key, value]) => {
      if (Number(value) > topValue) {
        topValue = Number(value);
        topKey = key;
      }
    });
    if (topKey !== null) return answerLabel(question, topKey, answer);
    if (Array.isArray(question.criteria)) {
      const index = Math.round(Number(answer.score) || 0);
      return question.criteria[index] || question.criteria[0] || '—';
    }
    return '—';
  }

  function renderResult(result) {
    setResultState('content');
    const { response, questions, duration, request } = result;
    const firstQuestion = questions[0];
    const firstAnswer = response.answers?.[firstQuestion.id];

    $('verdict-label').textContent = firstQuestion.label;
    if (!firstAnswer || firstAnswer.type === 'refusal') {
      $('verdict-value').textContent = '未返回';
      $('verdict-sub').textContent = '第一项判断没有可用答案。';
    } else if (firstAnswer.type === 'choice') {
      $('verdict-value').textContent = firstAnswer.choice;
      $('verdict-sub').textContent = `选中概率 ${pct(firstAnswer.probabilities?.[firstAnswer.choice], 1)} · 置信度 ${pct(firstAnswer.confidence, 1)}`;
    } else if (firstAnswer.type === 'score') {
      $('verdict-value').textContent = Number(firstAnswer.score).toFixed(2);
      $('verdict-sub').textContent = `${nearestScoreLevel(firstQuestion, firstAnswer)} · 置信度 ${pct(firstAnswer.confidence, 1)}`;
    } else if (firstAnswer.type === 'noul') {
      $('verdict-value').textContent = Number(firstAnswer.noul) >= 0.5 ? '倾向是' : '倾向否';
      $('verdict-sub').textContent = `P(是) ${pct(firstAnswer.noul, 1)} · P(否) ${pct(1 - Number(firstAnswer.noul), 1)}`;
    } else {
      $('verdict-value').textContent = '—';
      $('verdict-sub').textContent = '不支持的答案类型。';
    }

    const usage = response.usage || {};
    const metaParts = [
      response.model || runtime.settings.model,
      `${duration} ms`,
      usage.input_tokens != null ? `${Number(usage.input_tokens).toLocaleString('zh-CN')} input` : '',
      usage.output_tokens != null ? `${Number(usage.output_tokens).toLocaleString('zh-CN')} output` : '',
      usage.cost != null ? `$${Number(usage.cost).toFixed(6)}` : '',
    ].filter(Boolean);
    $('run-meta').textContent = metaParts.join('\n');

    const lowAnswers = [];
    questions.forEach((q) => {
      const a = response.answers?.[q.id];
      if ((q.type === 'choice' || q.type === 'score') && Number.isFinite(Number(a?.confidence))) {
        if (Number(a.confidence) < runtime.settings.threshold) {
          lowAnswers.push(`${q.label} ${pct(a.confidence, 1)}`);
        }
      }
    });

    const warning = $('confidence-warning');
    warning.hidden = lowAnswers.length === 0;
    $('confidence-warning-text').textContent = lowAnswers.length
      ? `以下结果低于 ${pct(runtime.settings.threshold)} 置信度阈值，建议人工复核：${lowAnswers.join('、')}。`
      : '';

    const answers = $('answers');
    answers.replaceChildren();
    questions.forEach((question, index) => {
      answers.appendChild(buildAnswerCard(question, response.answers?.[question.id], index));
    });

    $('raw-response').textContent = JSON.stringify(response, null, 2);
    $('copy-result').disabled = false;

    requestAnimationFrame(() => {
      $('result-panel').scrollIntoView({
        behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
        block: 'start',
      });
    });
  }

  function buildProbabilityList(question, answer) {
    const probabilities = answer.probabilities || {};
    const entries = Object.entries(probabilities)
      .map(([key, value]) => ({ key, value: Number(value) || 0 }))
      .sort((a, b) => b.value - a.value);
    const list = document.createElement('div');
    list.className = 'jv-probs';

    entries.forEach((entry, index) => {
      const row = document.createElement('div');
      row.className = `jv-prob${index === 0 ? ' is-top' : ''}`;

      const label = document.createElement('div');
      label.className = 'jv-prob__label';
      const mark = document.createElement('i');
      const text = document.createElement('span');
      text.textContent = answerLabel(question, entry.key, answer);
      label.append(mark, text);

      const bar = document.createElement('div');
      bar.className = 'jv-prob__bar';
      const fill = document.createElement('span');
      fill.style.width = `${Math.max(0, Math.min(100, entry.value * 100))}%`;
      bar.appendChild(fill);

      const value = document.createElement('span');
      value.className = 'jv-prob__pct';
      value.textContent = pct(entry.value, 1);

      row.append(label, bar, value);
      list.appendChild(row);
    });

    return list;
  }

  function buildAnswerCard(question, answer, index) {
    const card = document.createElement('article');
    card.className = 'jv-answer';

    const head = document.createElement('div');
    head.className = 'jv-answer__head';

    const title = document.createElement('div');
    title.className = 'jv-answer__title';
    const num = document.createElement('span');
    num.className = 'jv-answer__num';
    num.textContent = String(index + 1).padStart(2, '0');
    const label = document.createElement('b');
    label.textContent = question.label;
    title.append(num, label);

    const confidence = document.createElement('span');
    confidence.className = 'jv-conf';
    if ((question.type === 'choice' || question.type === 'score') && Number.isFinite(Number(answer?.confidence))) {
      const low = Number(answer.confidence) < runtime.settings.threshold;
      confidence.classList.toggle('is-low', low);
      confidence.textContent = `置信 ${pct(answer.confidence, 1)}${low ? ' · 复核' : ''}`;
      if (low) card.classList.add('is-low');
    } else {
      confidence.textContent = typeLabel(question.type);
    }

    head.append(title, confidence);
    card.appendChild(head);

    if (!answer || answer.type === 'refusal') {
      const refusal = document.createElement('div');
      refusal.className = 'jv-refusal';
      refusal.textContent = '模型拒绝回答这个问题，没有返回概率或选项。';
      card.appendChild(refusal);
      return card;
    }

    if (answer.type === 'choice') {
      const value = document.createElement('div');
      value.className = 'jv-answer__value';
      const strong = document.createElement('strong');
      strong.textContent = answer.choice;
      const sub = document.createElement('span');
      sub.textContent = `选中概率 ${pct(answer.probabilities?.[answer.choice], 1)}`;
      value.append(strong, sub);
      card.append(value, buildProbabilityList(question, answer));
    } else if (answer.type === 'score') {
      const value = document.createElement('div');
      value.className = 'jv-answer__value';
      const strong = document.createElement('strong');
      const maxScore = Math.max(0, (Array.isArray(question.criteria) ? question.criteria.length : 1) - 1);
      strong.textContent = `${Number(answer.score).toFixed(2)} / ${maxScore}`;
      const sub = document.createElement('span');
      sub.textContent = `最高概率等级：${nearestScoreLevel(question, answer)}`;
      value.append(strong, sub);
      card.append(value, buildProbabilityList(question, answer));
    } else if (answer.type === 'noul') {
      const n = Math.max(0, Math.min(1, Number(answer.noul)));
      const value = document.createElement('div');
      value.className = 'jv-answer__value';
      const strong = document.createElement('strong');
      strong.textContent = `${n >= 0.5 ? '是' : '否'} · ${pct(n, 1)}`;
      const sub = document.createElement('span');
      sub.textContent = n >= 0.5
        ? `“是”的概率高于 50%，距确定仍有 ${pct(1 - n, 1)} 的不确定。`
        : `“否”的概率更高，“是”的概率为 ${pct(n, 1)}。`;
      value.append(strong, sub);

      const meter = document.createElement('div');
      meter.className = 'jv-noul-meter';
      meter.setAttribute('aria-hidden', 'true');
      const pointer = document.createElement('span');
      pointer.style.left = `${n * 100}%`;
      meter.appendChild(pointer);

      const scale = document.createElement('div');
      scale.className = 'jv-noul-scale';
      const no = document.createElement('span');
      no.textContent = '否 0';
      const yes = document.createElement('span');
      yes.textContent = '是 1';
      scale.append(no, yes);

      card.append(value, meter, scale);
    } else {
      const unknown = document.createElement('div');
      unknown.className = 'jv-refusal';
      unknown.textContent = `返回了未识别的答案类型：${answer.type}`;
      card.appendChild(unknown);
    }

    return card;
  }

  /* ============================================================
     事件与初始化
     ============================================================ */

  function bindEvents() {
    $('material').addEventListener('input', updateInputStats);
    $('material').addEventListener('keydown', (event) => {
      if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
        event.preventDefault();
        runJudge();
      }
    });

    $('open-file').addEventListener('click', () => $('file-input').click());
    $('file-input').addEventListener('change', async (event) => {
      const file = event.target.files?.[0];
      try {
        await readTextFile(file);
      } catch (error) {
        toast(error?.message || String(error));
      } finally {
        event.target.value = '';
      }
    });

    const dropzone = $('dropzone');
    ['dragenter', 'dragover'].forEach((type) => {
      dropzone.addEventListener(type, (event) => {
        event.preventDefault();
        dropzone.classList.add('is-dragging');
      });
    });
    ['dragleave', 'drop'].forEach((type) => {
      dropzone.addEventListener(type, (event) => {
        event.preventDefault();
        dropzone.classList.remove('is-dragging');
      });
    });
    dropzone.addEventListener('drop', async (event) => {
      const file = event.dataTransfer?.files?.[0];
      try {
        await readTextFile(file);
      } catch (error) {
        toast(error?.message || String(error));
      }
    });

    $('clear-file').addEventListener('click', () => {
      clearFileMeta();
      $('material').value = '';
      updateInputStats();
      $('material').focus();
    });

    $('load-sample').addEventListener('click', () => {
      clearFileMeta();
      $('material').value = activeScenario().sample;
      updateInputStats();
      $('material').focus();
      toast('已填入当前场景示例。');
    });

    $('run-judge').addEventListener('click', runJudge);
    $('edit-in-custom').addEventListener('click', copyActiveScenarioToCustom);
    $('add-question').addEventListener('click', addCustomQuestion);

    $('open-settings').addEventListener('click', openSettings);
    $('close-settings').addEventListener('click', () => $('settings-dialog').close());
    $('settings-form').addEventListener('submit', saveSettings);
    $('clear-key').addEventListener('click', clearKey);
    $('test-connection').addEventListener('click', testConnection);
    $('toggle-key').addEventListener('click', () => {
      const input = $('api-key-input');
      const showing = input.type === 'text';
      input.type = showing ? 'password' : 'text';
      $('toggle-key').textContent = showing ? '显示' : '隐藏';
    });
    $('threshold-input').addEventListener('input', () => {
      $('threshold-output').textContent = `${$('threshold-input').value}%`;
    });
    $('provider-select').addEventListener('change', () => {
      applyProviderPreset($('provider-select').value, true);
      $('connect-status').textContent = '';
      $('connect-status').className = 'jv-connect-status';
    });
    $('settings-dialog').addEventListener('click', (event) => {
      if (event.target === $('settings-dialog')) $('settings-dialog').close();
    });

    $('copy-result').addEventListener('click', async () => {
      if (!runtime.lastResult) return;
      const payload = {
        scenario: runtime.lastResult.scenario,
        created_at: runtime.lastResult.createdAt,
        request: runtime.lastResult.request,
        response: runtime.lastResult.response,
      };
      const ok = await copyText(JSON.stringify(payload, null, 2));
      toast(ok ? '判断结果 JSON 已复制。' : '复制失败，请手动选择原始响应。');
    });
  }

  function init() {
    renderScenarios();
    selectScenario(runtime.activeId, { force: true });
    bindEvents();
    updateInputStats();
    updateKeyState();
  }

  init();
})();
