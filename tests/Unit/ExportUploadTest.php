<?php

declare(strict_types=1);

namespace Tests\Unit;

use App\Support\Project\DiskRoom;
use App\Support\Project\ExportUpload;
use Illuminate\Support\Facades\File;
use RuntimeException;
use Tests\TestCase;

/** An export's way from the desktop window to the chosen file, in pieces (Night 27). */
final class ExportUploadTest extends TestCase
{
    private const ID = '3f0c1a52-7d1e-4c55-9a5b-0a1b2c3d4e5f';

    private const OTHER = '4f0c1a52-7d1e-4c55-9a5b-0a1b2c3d4e5f';

    private string $dir;

    private ExportUpload $exports;

    protected function setUp(): void
    {
        parent::setUp();
        $this->dir = sys_get_temp_dir().'/bckgrnd-export-'.bin2hex(random_bytes(6));
        mkdir($this->dir);
        $this->exports = new ExportUpload($this->dir.'/exports');
    }

    protected function tearDown(): void
    {
        File::deleteDirectory($this->dir);
        parent::tearDown();
    }

    private function refuses(string $message, callable $do): void
    {
        try { $do(); } catch (RuntimeException $e) {
            $this->assertStringContainsString($message, $e->getMessage());

            return;
        }
        $this->fail("Not refused: {$message}");
    }

    private static function wav(int $bytes): string
    {
        return 'RIFF'.pack('V', $bytes - 8).'WAVE'.random_bytes($bytes - 12);
    }

    public function test_pieces_become_the_chosen_file_whole(): void
    {
        $wav = self::wav(50_000);
        foreach (str_split($wav, 20_000) as $i => $piece) $this->exports->add(self::ID, $i * 20_000, $piece);
        $this->assertSame('wav', $this->exports->finish(self::ID, 50_000));
        $out = $this->dir.'/mine.wav';
        file_put_contents($out, 'an older export');
        $this->exports->saveTo(self::ID, $out);
        $this->assertSame($wav, file_get_contents($out));
        $this->exports->discard(self::ID);
        $this->assertSame([], glob($this->dir.'/exports/*'));
        $this->assertSame([], glob($this->dir.'/.bckgrnd-*'));
    }

    public function test_a_zip_is_told_from_a_wav_and_anything_else_is_refused(): void
    {
        $this->exports->add(self::ID, 0, "PK\x03\x04".str_repeat('x', 40));
        $this->assertSame('zip', $this->exports->finish(self::ID, 44));
        $this->exports->add(self::OTHER, 0, '<?php echo "no audio";');
        $this->refuses('neither a WAV nor a ZIP', fn () => $this->exports->finish(self::OTHER, 22));
    }

    public function test_a_missing_or_repeated_piece_is_refused(): void
    {
        $this->exports->add(self::ID, 0, self::wav(100));
        $this->refuses('out of order', fn () => $this->exports->add(self::ID, 200, 'late'));
        $this->refuses('out of order', fn () => $this->exports->add(self::ID, 40, 'again'));
        $this->refuses('did not arrive whole', fn () => $this->exports->finish(self::ID, 200));
        $this->refuses('did not arrive whole', fn () => $this->exports->finish(self::OTHER, 100));
    }

    public function test_a_new_export_clears_what_an_abandoned_one_left(): void
    {
        $this->exports->add(self::ID, 0, self::wav(100));
        $this->exports->add(self::OTHER, 0, self::wav(100));
        $this->assertCount(1, glob($this->dir.'/exports/*.part'));
    }

    /** Night 28: Laravel turns the full disk's warning into an exception, which skipped the clean-up. */
    public function test_a_full_disk_is_said_in_words_and_keeps_nothing(): void
    {
        if (!is_writable('/dev/full')) $this->markTestSkipped('Needs /dev/full.');
        $part = $this->dir.'/full.part';
        symlink('/dev/full', $part);
        $this->refuses('The disk is full', fn () => DiskRoom::append($part, str_repeat('x', 100_000)));
        $this->assertFalse(is_link($part), 'nothing is left behind');
    }

    public function test_room_is_checked_first_and_an_abandoned_upload_counts_as_room(): void
    {
        $this->exports->add(self::ID, 0, self::wav(100));
        $this->refuses('Not enough disk space', fn () => $this->exports->room(PHP_INT_MAX - DiskRoom::SPARE));
        $this->assertSame([], glob($this->dir.'/exports/*.part'));
        $this->exports->room(1);
        $this->addToAssertionCount(1);
    }

    public function test_ids_and_sizes_are_checked(): void
    {
        $this->refuses('Invalid export ID', fn () => $this->exports->add('../../secrets', 0, 'x'));
        $this->refuses('not a size the app sends', fn () => $this->exports->add(self::ID, 0, ''));
        $this->refuses('too large', fn () => $this->exports->add(self::ID, ExportUpload::MAX_SIZE, 'x'));
    }

    public function test_a_failed_save_keeps_the_file_that_was_there(): void
    {
        $this->exports->add(self::ID, 0, self::wav(100));
        $this->refuses('', fn () => @$this->exports->saveTo(self::ID, $this->dir.'/no-such-folder/mine.wav'));
        $this->assertSame('wav', $this->exports->finish(self::ID, 100), 'the upload is still there to try again');
    }

    public function test_a_replacement_that_fails_leaves_the_file_as_it_was(): void
    {
        $this->exports->add(self::ID, 0, self::wav(100));
        $folder = $this->dir.'/locked';
        mkdir($folder);
        file_put_contents($folder.'/mine.wav', 'an older export');
        chmod($folder, 0500);
        // Root writes a 0500 folder anyway (ProjectFilesTest says more), so nothing would fail.
        if (is_writable($folder)) {
            chmod($folder, 0700);
            $this->markTestSkipped('This user can write a 0500 folder (root?), so a failed save cannot be staged.');
        }
        try { $this->refuses('', fn () => @$this->exports->saveTo(self::ID, $folder.'/mine.wav')); }
        finally { chmod($folder, 0700); }
        $this->assertSame('an older export', file_get_contents($folder.'/mine.wav'));
        $this->assertSame(['.', '..', 'mine.wav'], scandir($folder));
    }
}
