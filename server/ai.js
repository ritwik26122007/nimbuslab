import { SYSTEM_CONFIG } from './config.js';

/**
 * Optional AI Bonus: Plain-English VM Sizing Assistant.
 * Uses the free, card-free Hugging Face Inference API if HF_API_TOKEN is set.
 * Falls back cleanly to a smart rule-based NLP sizer when no token is configured
 * or when the free endpoint is cold/unavailable.
 */
function ruleBasedRecommend(promptText) {
  const text = promptText.toLowerCase();

  // Extract approximate student/user count if mentioned
  const countMatch = text.match(/(\d+)\s*(?:students?|users?|people|members?|devs?|developers?|learners?|clients?)/);
  const count = countMatch ? Number(countMatch[1]) : 1;

  // Choose OS image
  let os_image = 'ubuntu-22.04';
  if (/(python|jupyter|ml|machine learning|data science|pandas|numpy|ai|deep learning|pytorch|tensorflow)/.test(text)) {
    os_image = 'python-lab';
  } else if (/(alpine|tiny|micro|minimal|ci|runner|container|lightweight)/.test(text)) {
    os_image = 'alpine-3.20';
  } else if (/(debian|postgres|mysql|mongo|database|db|sql|redis|backend)/.test(text)) {
    os_image = 'debian-12';
  } else if (/(fedora|rust|c\+\+|gcc|compiler|desktop|workstation|node)/.test(text)) {
    os_image = 'fedora-40';
  } else if (/(rocky|rhel|centos|enterprise|redhat|network|security|sysadmin)/.test(text)) {
    os_image = 'rocky-9';
  }

  // Size vCPU & RAM within single host limits
  let vcpu = 2;
  let ram_gb = 4;

  if (/(tiny|micro|small|light|basic|test|demo|single)/.test(text) && count <= 5) {
    vcpu = 1;
    ram_gb = 2;
  } else if (count >= 60 || /(heavy|large|big|cluster|training|llm|production|huge)/.test(text)) {
    vcpu = 12;
    ram_gb = 16;
  } else if (count >= 30 || /(lab|class|workshop|batch|medium|jupyter|database|ml)/.test(text)) {
    vcpu = 8;
    ram_gb = 12;
  } else if (count >= 10 || /(team|group|project|api|web|server|docker)/.test(text)) {
    vcpu = 4;
    ram_gb = 8;
  }

  // Special workload bumps
  if (/(deep learning|llm|training|spark|hadoop|video)/.test(text)) {
    vcpu = Math.min(SYSTEM_CONFIG.HOST_VCPU_CAPACITY, Math.max(vcpu, 12));
    ram_gb = Math.min(SYSTEM_CONFIG.HOST_RAM_CAPACITY_GB, Math.max(ram_gb, 20));
  } else if (/(alpine)/.test(os_image) && count <= 5) {
    vcpu = 1;
    ram_gb = 1;
  }

  // Respect per-host limits
  vcpu = Math.max(1, Math.min(SYSTEM_CONFIG.HOST_VCPU_CAPACITY, vcpu));
  ram_gb = Math.max(1, Math.min(SYSTEM_CONFIG.HOST_RAM_CAPACITY_GB, ram_gb));

  // Build concise VM name
  const slugBase =
    os_image === 'python-lab'
      ? 'py-lab'
      : os_image === 'alpine-3.20'
        ? 'alpine-node'
        : os_image === 'debian-12'
          ? 'debian-svc'
          : os_image === 'fedora-40'
            ? 'fedora-dev'
            : os_image === 'rocky-9'
              ? 'rocky-srv'
              : 'ubuntu-vm';
  const suffix = count > 1 ? `${count}u` : String(Math.floor(10 + Math.random() * 89));
  const name = `${slugBase}-${suffix}`;

  const hourlyCost = Number(
    (
      vcpu * SYSTEM_CONFIG.BILLING.VCPU_PER_HOUR +
      ram_gb * SYSTEM_CONFIG.BILLING.RAM_GB_PER_HOUR
    ).toFixed(2)
  );

  const imgObj = SYSTEM_CONFIG.OS_IMAGES.find((i) => i.id === os_image);
  const explanation = `Matched ${imgObj?.name || os_image} for "${promptText.trim().slice(0, 70)}"${count > 1 ? ` sized for ~${count} concurrent users` : ''}. Estimated cost: ₹${hourlyCost}/hr while Running.`;

  return {
    name,
    vcpu,
    ram_gb,
    os_image,
    estimated_hourly_cost: hourlyCost,
    explanation,
    provider: 'NimbusLab Smart Rule Engine (set HF_API_TOKEN for Hugging Face LLM)',
  };
}

export async function recommendVmSize(promptText) {
  const cleaned = String(promptText || '').trim();
  if (!cleaned || cleaned.length < 3) {
    throw new Error('Please describe the workload you need (at least 3 characters).');
  }

  const hfToken = process.env.HF_API_TOKEN?.trim();
  const hfModel = process.env.HF_MODEL?.trim() || 'Qwen/Qwen2.5-7B-Instruct';

  if (hfToken) {
    const validImages = SYSTEM_CONFIG.OS_IMAGES.map((i) => i.id).join(', ');
    const sysPrompt = `You are a cloud VM sizing assistant. Return ONLY valid JSON with keys: name (kebab-case max 20 chars), vcpu (integer 1-${SYSTEM_CONFIG.HOST_VCPU_CAPACITY}), ram_gb (integer 1-${SYSTEM_CONFIG.HOST_RAM_CAPACITY_GB}), os_image (one of: ${validImages}), explanation (1 short sentence). No markdown.`;

    try {
      const response = await fetch(`https://router.huggingface.co/v1/chat/completions`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${hfToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: hfModel,
          messages: [
            { role: 'system', content: sysPrompt },
            { role: 'user', content: cleaned },
          ],
          max_tokens: 180,
          temperature: 0.2,
        }),
        signal: AbortSignal.timeout(8000),
      });

      if (response.ok) {
        const data = await response.json();
        const raw = data?.choices?.[0]?.message?.content || '';
        const jsonMatch = raw.match(/\{[\s\S]*\}/);
        if (jsonMatch) {
          const parsed = JSON.parse(jsonMatch[0]);
          const validIds = new Set(SYSTEM_CONFIG.OS_IMAGES.map((i) => i.id));
          const vcpu = Math.max(
            1,
            Math.min(SYSTEM_CONFIG.HOST_VCPU_CAPACITY, Math.round(Number(parsed.vcpu) || 2))
          );
          const ram_gb = Math.max(
            1,
            Math.min(SYSTEM_CONFIG.HOST_RAM_CAPACITY_GB, Math.round(Number(parsed.ram_gb) || 4))
          );
          const os_image = validIds.has(parsed.os_image) ? parsed.os_image : 'ubuntu-22.04';
          const name = String(parsed.name || 'nimbus-vm')
            .toLowerCase()
            .replace(/[^a-z0-9-]/g, '-')
            .replace(/-+/g, '-')
            .slice(0, 24);
          const hourlyCost = Number(
            (
              vcpu * SYSTEM_CONFIG.BILLING.VCPU_PER_HOUR +
              ram_gb * SYSTEM_CONFIG.BILLING.RAM_GB_PER_HOUR
            ).toFixed(2)
          );

          return {
            name: name || 'nimbus-vm',
            vcpu,
            ram_gb,
            os_image,
            estimated_hourly_cost: hourlyCost,
            explanation: String(parsed.explanation || 'Recommended by Hugging Face AI model.'),
            provider: `Hugging Face Inference (${hfModel})`,
          };
        }
      }
    } catch (err) {
      console.warn('[ai] Hugging Face request failed, falling back to rule engine:', err.message);
    }
  }

  return ruleBasedRecommend(cleaned);
}
