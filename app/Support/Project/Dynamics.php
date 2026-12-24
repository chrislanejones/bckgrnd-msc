<?php

declare(strict_types=1);

namespace App\Support\Project;

/**
 * A project's mix bus compressor (version 6, Night 23, ADR-037), as PHP reads it from
 * `contracts/dynamics.json`. Mirrors `readDynamics()` in `frontend/lib/dynamics.ts`.
 */
final class Dynamics extends ProjectSetting
{
    protected const NAME = 'dynamics';
}
