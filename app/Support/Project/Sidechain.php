<?php

declare(strict_types=1);

namespace App\Support\Project;

/**
 * A project's kick sidechain (version 7, Night 24, ADR-038), as PHP reads it from
 * `contracts/sidechain.json`. Mirrors `readSidechain()` in `frontend/lib/sidechain.ts`.
 */
final class Sidechain extends ProjectSetting
{
    protected const NAME = 'sidechain';
}
