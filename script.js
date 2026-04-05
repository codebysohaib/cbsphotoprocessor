// Configuration
const REMOVE_BG_API_KEY = 'kkNoyD6WNeDbXNHG7dZxTby4'; // Replace with your actual API key

// DOM Elements
const fileInput = document.getElementById('image-upload');
const imagePreview = document.getElementById('image-preview');
const previewPlaceholder = document.querySelector('.preview-placeholder');
const processBtn = document.getElementById('btn-process');
const printBtn = document.getElementById('btn-print');
const printQuantityInput = document.getElementById('print-quantity');
const printLayoutContainer = document.getElementById('print-layout');

// Cropper & Color DOM Elements
const btnOpenCropper = document.getElementById('btn-open-cropper');
const cropperModal = document.getElementById('cropper-modal');
const cropImage = document.getElementById('crop-image');
const btnCancelCrop = document.getElementById('btn-cancel-crop');
const btnConfirmCrop = document.getElementById('btn-confirm-crop');
const bgColorPicker = document.getElementById('bg-color-picker');

// --- STRICT STATE PIPELINE ---
let originalImageURL = null; // State 1: Object URL of uploaded file
let croppedBlob = null;      // State 2: Blob of the cropped area (for API)
let croppedURL = null;       // State 2b: Object URL of the cropped area (for UI preview)
let bgRemovedURL = null;     // State 3: Transparent image from API
let finalPrintURL = null;    // State 4: Canvas export (colored background + transparent image)

let cropperInstance = null;

/**
 * PIPELINE STEP 1: Upload Image
 */
fileInput.addEventListener('change', (event) => {
    const file = event.target.files[0];
    if (!file) return;

    originalImageURL = URL.createObjectURL(file);
    
    // Invalidate downstream states
    croppedBlob = null;
    croppedURL = null;
    bgRemovedURL = null;
    finalPrintURL = null;

    updatePreviewUI(originalImageURL);
});

/**
 * PIPELINE STEP 2: Cropping Phase
 */
btnOpenCropper.addEventListener('click', () => {
    if (!originalImageURL) {
        alert('Please upload an image first.');
        return;
    }

    cropImage.src = originalImageURL;
    cropperModal.classList.remove('hidden');

    cropperInstance = new Cropper(cropImage, {
        aspectRatio: 35 / 45,
        viewMode: 1,
        dragMode: 'move',
        zoomOnWheel: false
    });
});

btnCancelCrop.addEventListener('click', () => {
    if (cropperInstance) {
        cropperInstance.destroy();
        cropperInstance = null;
    }
    cropperModal.classList.add('hidden');
});

btnConfirmCrop.addEventListener('click', async () => {
    if (!cropperInstance) return;

    const croppedCanvas = cropperInstance.getCroppedCanvas();
    
    try {
        croppedBlob = await getCanvasBlob(croppedCanvas, 'image/png');
        croppedURL = URL.createObjectURL(croppedBlob);
        
        updatePreviewUI(croppedURL);

        // Invalidate downstream states
        bgRemovedURL = null;
        finalPrintURL = null;
    } catch (error) {
        console.error("Cropping failed:", error);
        alert("Failed to crop image.");
    }

    // Cleanup
    cropperInstance.destroy();
    cropperInstance = null;
    cropperModal.classList.add('hidden');
});

function getCanvasBlob(canvas, mimeType = 'image/png') {
    return new Promise((resolve, reject) => {
        canvas.toBlob((blob) => {
            if (blob) resolve(blob);
            else reject(new Error('Canvas to Blob conversion failed'));
        }, mimeType);
    });
}

/**
 * PIPELINE STEP 3: Remove Background
 */
processBtn.addEventListener('click', async () => {
    if (!croppedBlob) {
        alert('Please crop the image before processing the background.');
        return;
    }

    const originalBtnText = processBtn.textContent;
    processBtn.textContent = 'Removing Background...';
    processBtn.disabled = true;

    try {
        bgRemovedURL = await callRemoveBgAPI(croppedBlob);
        
        // Invalidate downstream states
        finalPrintURL = null;

        updatePreviewUI(bgRemovedURL);
    } catch (error) {
        console.error('Processing failed:', error);
        alert('Failed to remove background. Check console for details.');
    } finally {
        processBtn.textContent = originalBtnText;
        processBtn.disabled = false;
    }
});

/**
 * PIPELINE STEP 4: Generate Final Image (Promise Wrapped + Strict Onload)
 */
function generateFinalImage() {
    return new Promise((resolve, reject) => {
        if (!bgRemovedURL) {
            reject(new Error("Missing bgRemovedURL state."));
            return;
        }

        const img = new Image();
        
        // STRICT CONSTRAINT: Wait for image to load before drawing
        img.onload = () => {
            const canvas = document.createElement('canvas');
            const ctx = canvas.getContext('2d');

            canvas.width = 413;
            canvas.height = 531;

            // Fill canvas with selected background color
            ctx.fillStyle = bgColorPicker.value;
            ctx.fillRect(0, 0, canvas.width, canvas.height);

            // Draw the transparent API image over the background
            ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

            // Export to final state
            finalPrintURL = canvas.toDataURL('image/jpeg', 1.0);
            resolve(finalPrintURL);
        };

        img.onerror = () => reject(new Error("Failed to load background-removed image onto canvas."));
        
        // Trigger the load
        img.src = bgRemovedURL;
    });
}

/**
 * PIPELINE STEP 5: Print Logic (With Async Rendering Delay)
 */
printBtn.addEventListener('click', async () => {
    if (!bgRemovedURL) {
        alert('Please remove the background before printing.');
        return;
    }

    const quantity = parseInt(printQuantityInput.value, 10);
    if (isNaN(quantity) || quantity < 1) {
        alert('Please enter a valid print quantity.');
        return;
    }

    const originalBtnText = printBtn.textContent;
    printBtn.textContent = 'Preparing Print...';
    printBtn.disabled = true;

    try {
        // 1. Wait strictly for the final print URL to be generated
        await generateFinalImage();

        // 2. Clear previous layouts
        printLayoutContainer.innerHTML = '';

        // 3. Inject new images
        for (let i = 0; i < quantity; i++) {
            const imgElement = document.createElement('img');
            imgElement.src = finalPrintURL;
            imgElement.className = 'print-item';
            printLayoutContainer.appendChild(imgElement);
        }

        // 4. Delay print trigger to ensure the DOM paints the new images
        setTimeout(() => {
            window.print();
            
            // Restore button state (fires after the print dialog resolves)
            printBtn.textContent = originalBtnText;
            printBtn.disabled = false;
        }, 300);

    } catch (error) {
        console.error('Print generation failed:', error);
        alert('Failed to generate print sheet.');
        printBtn.textContent = originalBtnText;
        printBtn.disabled = false;
    }
});

/**
 * Background Removal API Helper
 */
async function callRemoveBgAPI(imageBlob) {
    const formData = new FormData();
    formData.append('size', 'auto');
    formData.append('image_file', imageBlob, 'cropped-image.png'); 

    const response = await fetch('https://api.remove.bg/v1.0/removebg', {
        method: 'POST',
        headers: {
            'X-Api-Key': REMOVE_BG_API_KEY
        },
        body: formData
    });

    if (!response.ok) throw new Error(`API Error: ${response.status}`);

    const returnedBlob = await response.blob();
    return URL.createObjectURL(returnedBlob);
}

/**
 * UI Helper: Update Preview Area
 */
function updatePreviewUI(imageUrl) {
    imagePreview.src = imageUrl;
    imagePreview.style.display = 'block';
    
    if (previewPlaceholder) {
        previewPlaceholder.style.display = 'none';
    }
}
/**
 * PIPELINE STEP 4: Generate Final Image
 * Refactored to support multiple formats (PNG for download, JPEG for print)
 */
function generateFinalImage(mimeType = 'image/jpeg') {
    return new Promise((resolve, reject) => {
        if (!bgRemovedURL) {
            reject(new Error("Missing bgRemovedURL state."));
            return;
        }

        const img = new Image();
        
        img.onload = () => {
            const canvas = document.createElement('canvas');
            const ctx = canvas.getContext('2d');

            // Exact passport dimensions at 300DPI
            canvas.width = 413;
            canvas.height = 531;

            // Fill canvas with selected background color
            ctx.fillStyle = bgColorPicker.value;
            ctx.fillRect(0, 0, canvas.width, canvas.height);

            // Draw the transparent API image over the background
            ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

            // Export to final state using the requested format
            finalPrintURL = canvas.toDataURL(mimeType, 1.0);
            resolve(finalPrintURL);
        };

        img.onerror = () => reject(new Error("Failed to load background-removed image onto canvas."));
        
        img.src = bgRemovedURL;
    });
}

/**
 * PIPELINE STEP 6: Download PNG Logic
 */
async function downloadPNG() {
    if (!bgRemovedURL) {
        alert('Please process and crop the image before downloading.');
        return;
    }

    const downloadBtn = document.getElementById('btn-download');
    const originalText = downloadBtn.textContent;
    
    try {
        downloadBtn.textContent = 'Generating...';
        downloadBtn.disabled = true;

        // 1. Await the promise with 'image/png' for lossless quality
        const pngDataUrl = await generateFinalImage('image/png');

        // 2. Create a temporary, invisible anchor element
        const link = document.createElement('a');
        
        // 3. Set attributes for download
        link.href = pngDataUrl;
        link.download = 'passport-photo.png';
        
        // 4. Programmatically trigger the download
        document.body.appendChild(link); // Append briefly for broader browser support
        link.click();
        document.body.removeChild(link);

    } catch (error) {
        console.error('Download failed:', error);
        alert('Failed to generate download.');
    } finally {
        downloadBtn.textContent = originalText;
        downloadBtn.disabled = false;
    }
}

// Attach the function to the event listener
document.getElementById('btn-download').addEventListener('click', downloadPNG);