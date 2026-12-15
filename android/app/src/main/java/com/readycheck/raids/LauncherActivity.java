/*
 * Copyright 2020 Google Inc.
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *      http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */
package com.readycheck.raids;

import android.content.pm.ActivityInfo;
import android.content.res.Resources;
import android.graphics.drawable.Drawable;
import android.widget.ImageView;
import java.util.Random;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;



public class LauncherActivity
        extends com.google.androidbrowserhelper.trusted.LauncherActivity {
    

    

    // 启动画面：每次随机一张副本原画（奥妮克希亚/海加尔/古墓/黑石塔上层）。
    // 启动画面的图片写死在清单里（@drawable/splash），所以在 onCreate 期间把它换成随机的那张。
    private static final int[] SPLASH_ART = {
        R.drawable.splash_art1, R.drawable.splash_art2, R.drawable.splash_art3, R.drawable.splash_art4,
    };
    private SplashResources mSplashResources;
    private boolean mPickingSplash;

    @Override
    public Resources getResources() {
        Resources base = super.getResources();
        if (!mPickingSplash) return base;
        if (mSplashResources == null) {
            mSplashResources = new SplashResources(base, R.drawable.splash,
                    SPLASH_ART[new Random().nextInt(SPLASH_ART.length)]);
        }
        return mSplashResources;
    }

    /** 整张图铺满屏幕（多余的上下或左右裁掉） */
    @Override
    protected ImageView.ScaleType getSplashImageScaleType() {
        return ImageView.ScaleType.CENTER_CROP;
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        mPickingSplash = true;
        try {
            super.onCreate(savedInstanceState);
        } finally {
            mPickingSplash = false;
        }
        // Setting an orientation crashes the app due to the transparent background on Android 8.0
        // Oreo and below. We only set the orientation on Oreo and above. This only affects the
        // splash screen and Chrome will still respect the orientation.
        // See https://github.com/GoogleChromeLabs/bubblewrap/issues/496 for details.
        if (Build.VERSION.SDK_INT > Build.VERSION_CODES.O) {
            setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_USER_PORTRAIT);
        } else {
            setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED);
        }
    }

    @Override
    protected Uri getLaunchingUrl() {
        // Get the original launch Url.
        Uri uri = super.getLaunchingUrl();

        

        return uri;
    }

    /** 只把 @drawable/splash 换成另一张图，其余资源原样 */
    @SuppressWarnings("deprecation")
    private static final class SplashResources extends Resources {
        private final int mFrom;
        private final int mTo;

        SplashResources(Resources base, int from, int to) {
            super(base.getAssets(), base.getDisplayMetrics(), base.getConfiguration());
            mFrom = from;
            mTo = to;
        }

        @Override
        public Drawable getDrawable(int id, Resources.Theme theme) throws NotFoundException {
            return super.getDrawable(id == mFrom ? mTo : id, theme);
        }

        @Override
        public Drawable getDrawable(int id) throws NotFoundException {
            return super.getDrawable(id == mFrom ? mTo : id);
        }
    }
}
