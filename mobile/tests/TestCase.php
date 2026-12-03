<?php

declare(strict_types=1);

namespace Tests;

use Illuminate\Foundation\Testing\TestCase as BaseTestCase;

abstract class TestCase extends BaseTestCase
{
    /** The repository root, when the shell sits in its checkout (not on a device). */
    protected static function repositoryRoot(): string
    {
        return dirname(__DIR__, 2);
    }
}
