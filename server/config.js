/**
 * NimbusLab — Single Source of Truth for System Parameters
 * Cloud Hackathon 2026 · Problem 1 · Fundamental Cloud Computing (25VA302)
 *
 * Every student builds with these exact page 1 values.
 * To change any parameter (e.g. during the viva), edit this file only.
 */

export const SYSTEM_CONFIG = {
  // Cluster topology (Page 1 parameters)
  PHYSICAL_HOSTS: 4,
  HOST_PHYSICAL_CORES: 16,
  HOST_RAM_GB: 32,

  // Virtualization & overcommit ratios
  // CPU is overcommitted 1.5x -> 16 * 1.5 = 24 vCPU per host
  // RAM is NEVER overcommitted -> 1.0x (32 GB per host)
  CPU_OVERCOMMIT_RATIO: 1.5,
  RAM_OVERCOMMIT_RATIO: 1.0,

  get HOST_VCPU_CAPACITY() {
    return Math.floor(this.HOST_PHYSICAL_CORES * this.CPU_OVERCOMMIT_RATIO);
  },

  get HOST_RAM_CAPACITY_GB() {
    return Math.floor(this.HOST_RAM_GB * this.RAM_OVERCOMMIT_RATIO);
  },

  // Placement policy: 'best-fit' (default) or 'first-fit'
  DEFAULT_PLACEMENT_POLICY: 'best-fit',
  VALID_PLACEMENT_POLICIES: ['best-fit', 'first-fit'],

  // Metering & Billing rates (INR, simulated — no real money charged)
  BILLING: {
    CURRENCY: 'INR',
    SYMBOL: '₹',
    VCPU_PER_HOUR: 3.0,
    RAM_GB_PER_HOUR: 0.5,
  },

  // Power model used for the Consolidation energy-savings estimate
  POWER_MODEL: {
    IDLE_WATTS_PER_HOST: 180,     // Baseline draw of an online physical server
    ACTIVE_WATTS_PER_VCPU: 4.5,   // Incremental draw per allocated vCPU
    ELECTRICITY_RATE_PER_KWH: 8.0, // Approx. INR per kWh commercial tariff
    CO2_KG_PER_KWH: 0.71,         // Approx. India grid emission factor
  },

  // Host definitions generated strictly from PHYSICAL_HOSTS
  get INITIAL_HOSTS() {
    return Array.from({ length: this.PHYSICAL_HOSTS }, (_, i) => {
      const num = String(i + 1).padStart(2, '0');
      return {
        id: `host-${num}`,
        name: `ABES-SRV-${num}`,
        rack: `Rack A${Math.floor(i / 2) + 1}`,
        zone: i < 2 ? 'az-north-1a' : 'az-north-1b',
        physical_cores: this.HOST_PHYSICAL_CORES,
        ram_gb: this.HOST_RAM_GB,
        vcpu_capacity: this.HOST_VCPU_CAPACITY,
        ram_capacity_gb: this.HOST_RAM_CAPACITY_GB,
      };
    });
  },

  // OS Image Catalogue (minimum 4 required; 6 provided for ABES labs)
  OS_IMAGES: [
    {
      id: 'ubuntu-22.04',
      name: 'Ubuntu 22.04 LTS',
      family: 'Linux',
      tag: 'General Purpose',
      description: 'Stable server OS for web apps, Docker labs and systems programming.',
      min_vcpu: 1,
      min_ram_gb: 1,
      accent: 'orange',
    },
    {
      id: 'python-lab',
      name: 'Python 3.12 Data Lab',
      family: 'Linux',
      tag: 'Teaching Lab',
      description: 'Preloaded with Jupyter, NumPy, Pandas, scikit-learn and Git.',
      min_vcpu: 2,
      min_ram_gb: 4,
      accent: 'blue',
    },
    {
      id: 'debian-12',
      name: 'Debian 12 Bookworm',
      family: 'Linux',
      tag: 'Lightweight',
      description: 'Minimal, rock-solid Linux environment for backend & database services.',
      min_vcpu: 1,
      min_ram_gb: 1,
      accent: 'rose',
    },
    {
      id: 'alpine-3.20',
      name: 'Alpine Linux 3.20',
      family: 'Linux',
      tag: 'Micro VM',
      description: 'Security-oriented ultra-light image ideal for microservices & CI runners.',
      min_vcpu: 1,
      min_ram_gb: 1,
      accent: 'cyan',
    },
    {
      id: 'fedora-40',
      name: 'Fedora 40 Workstation',
      family: 'Linux',
      tag: 'Developer',
      description: 'Modern toolchain with GCC, Node.js, Rust and container utilities.',
      min_vcpu: 2,
      min_ram_gb: 2,
      accent: 'indigo',
    },
    {
      id: 'rocky-9',
      name: 'Rocky Linux 9',
      family: 'Linux',
      tag: 'Enterprise',
      description: 'RHEL-compatible OS for enterprise administration and networking labs.',
      min_vcpu: 2,
      min_ram_gb: 2,
      accent: 'emerald',
    },
  ],
};

// Submission & /health metadata (read from environment variables — zero secrets)
export const HEALTH_META = {
  roll_no: process.env.ROLL_NO || 'REPLACE_WITH_ROLL_NO',
  problem: Number(process.env.PROBLEM_NUMBER || 1),
  commit:
    process.env.GIT_COMMIT ||
    process.env.RENDER_GIT_COMMIT?.slice(0, 7) ||
    process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) ||
    'dev',
};

export default SYSTEM_CONFIG;
